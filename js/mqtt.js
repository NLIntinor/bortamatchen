// Minimal MQTT 3.1.1-klient över WebSocket (bara QoS 0). Räcker för att
// skicka små JSON-meddelanden mellan mobilerna via en publik mäklare, och
// gör att sidan inte behöver något externt bibliotek.

const enc = new TextEncoder()
const dec = new TextDecoder()

function field (str) {
  const b = enc.encode(str)
  const out = new Uint8Array(2 + b.length)
  out[0] = b.length >> 8
  out[1] = b.length & 0xff
  out.set(b, 2)
  return out
}

function packet (header, ...parts) {
  const len = parts.reduce((n, p) => n + p.length, 0)
  const lenBytes = []
  let rest = len
  do {
    let b = rest % 128
    rest = Math.floor(rest / 128)
    if (rest > 0) b |= 0x80
    lenBytes.push(b)
  } while (rest > 0)
  const out = new Uint8Array(1 + lenBytes.length + len)
  out[0] = header
  out.set(lenBytes, 1)
  let at = 1 + lenBytes.length
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

export function encodeConnect (clientId, keepAlive, { username, password } = {}) {
  // Protokollnamn, nivå 4, flaggor: clean session (+ användare och lösenord).
  const auth = username !== undefined
  const head = Uint8Array.of(4, auth ? 0xc2 : 0x02, keepAlive >> 8, keepAlive & 0xff)
  const creds = auth ? [field(username), field(password ?? '')] : []
  return packet(0x10, field('MQTT'), head, field(clientId), ...creds)
}

export function encodeSubscribe (packetId, topic) {
  return packet(0x82, Uint8Array.of(packetId >> 8, packetId & 0xff), field(topic), Uint8Array.of(0))
}

export function encodePublish (topic, payload) {
  return packet(0x30, field(topic), enc.encode(payload))
}

export const PINGREQ = Uint8Array.of(0xc0, 0)

/** Delar upp en byteström i MQTT-paket; klarar både hopslagna och delade block. */
export class Parser {
  constructor () {
    this.buf = new Uint8Array(0)
  }

  push (chunk) {
    const joined = new Uint8Array(this.buf.length + chunk.length)
    joined.set(this.buf)
    joined.set(chunk, this.buf.length)
    this.buf = joined
    const out = []
    for (;;) {
      const b = this.buf
      if (b.length < 2) break
      let len = 0
      let mult = 1
      let i = 1
      let complete = false
      while (i < b.length && i <= 4) {
        const d = b[i++]
        len += (d & 0x7f) * mult
        mult *= 128
        if (!(d & 0x80)) {
          complete = true
          break
        }
      }
      if (!complete || b.length < i + len) break
      out.push({ type: b[0] >> 4, flags: b[0] & 0x0f, body: b.slice(i, i + len) })
      this.buf = b.slice(i + len)
    }
    return out
  }
}

export function decodePublish (pkt) {
  const b = pkt.body
  const tlen = (b[0] << 8) | b[1]
  let at = 2 + tlen
  if ((pkt.flags >> 1) & 3) at += 2 // paket-id finns bara vid QoS > 0
  return { topic: dec.decode(b.slice(2, 2 + tlen)), payload: dec.decode(b.slice(at)) }
}

const KEEPALIVE_S = 45
const PING_MS = 15000
const RETRY_MS = 1500
const PROBE_MS = 3000
const CONNECT_MS = 10000

export class MqttClient {
  constructor ({ url, clientId, username, password, onMessage, onStatus, WebSocketImpl, timers }) {
    this.url = url
    this.auth = { username, password }
    this.clientId = clientId
    this.onMessage = onMessage ?? (() => {})
    this.onStatus = onStatus ?? (() => {})
    this.WS = WebSocketImpl ?? globalThis.WebSocket
    this.timers = timers ?? {
      setTimeout: (f, ms) => setTimeout(f, ms),
      setInterval: (f, ms) => setInterval(f, ms),
      clearTimeout: (id) => clearTimeout(id),
      clearInterval: (id) => clearInterval(id)
    }
    this.topics = new Set()
    this.up = false
    this.closed = false
    this.packetId = 0
    this.ws = null
    this.pingTimer = null
    this.retryTimer = null
    this.unanswered = 0
    this.tries = 0
    this.stage = 'nere'
    this.lastError = ''
    this._connect()
  }

  /** Läget just nu, för felsökningsrutan. */
  diag () {
    return { up: this.up, tries: this.tries, stage: this.stage, lastError: this.lastError }
  }

  _connect () {
    if (this.closed) return
    const parser = new Parser()
    let ws
    this.tries += 1
    try {
      ws = new this.WS(this.url, ['mqtt'])
    } catch (e) {
      this.stage = 'nere'
      this.lastError = 'kunde inte skapas: ' + (e?.message ?? e)
      this._retryLater()
      return
    }
    this.ws = ws
    this.stage = 'ansluter'
    ws.binaryType = 'arraybuffer'
    ws.onopen = () => {
      this.stage = 'öppen, väntar på svar'
      this._raw(encodeConnect(this.clientId, KEEPALIVE_S, this.auth))
    }
    // En spärrad port kan låta anslutningen hänga i minuter utan fel.
    this.timers.setTimeout(() => {
      if (ws === this.ws && !this.up) this._drop('inget svar inom ' + CONNECT_MS / 1000 + ' s')
    }, CONNECT_MS)
    ws.onmessage = (ev) => {
      if (ws !== this.ws || !(ev.data instanceof ArrayBuffer)) return
      for (const pkt of parser.push(new Uint8Array(ev.data))) this._handle(pkt)
    }
    ws.onerror = () => {}
    ws.onclose = (ev) => {
      if (ws !== this.ws) return
      const when = this.up ? 'efter att ha varit uppe' : this.stage === 'ansluter' ? 'innan anslutningen öppnades' : 'innan servern svarade'
      this._down(`stängd (kod ${ev?.code ?? 'okänd'}) ${when}`)
    }
  }

  _handle (pkt) {
    if (pkt.type === 2) {
      if (pkt.body[1] !== 0) {
        this._drop(`servern nekade inloggningen (kod ${pkt.body[1]})`)
        return
      }
      this.up = true
      this.stage = 'uppe'
      this.lastError = ''
      this.unanswered = 0
      for (const t of this.topics) this._sub(t)
      this.pingTimer = this.timers.setInterval(() => this._ping(), PING_MS)
      this.onStatus(true)
    } else if (pkt.type === 3) {
      const { topic, payload } = decodePublish(pkt)
      this.onMessage(topic, payload)
    } else if (pkt.type === 13) {
      this.unanswered = 0
    }
  }

  _ping () {
    if (this.unanswered > 0) {
      this._drop('servern slutade svara')
      return
    }
    this.unanswered += 1
    this._raw(PINGREQ)
  }

  /**
   * Snabbkoll att anslutningen lever, t.ex. när mobilen vaknat ur viloläge och
   * webbläsaren ännu inte märkt att uttaget är dött.
   */
  probe () {
    if (!this.up || this.closed) return
    const ws = this.ws
    this.unanswered += 1
    this._raw(PINGREQ)
    this.timers.setTimeout(() => {
      if (ws === this.ws && this.unanswered > 0) this._drop('servern slutade svara')
    }, PROBE_MS)
  }

  /** Stänger en anslutning som inte längre går att lita på och försöker igen. */
  _drop (reason) {
    const ws = this.ws
    if (ws) {
      ws.onclose = null
      try {
        ws.close()
      } catch {
        // Redan stängd.
      }
    }
    this._down(reason)
  }

  _down (reason) {
    this.ws = null
    this.stage = 'nere'
    if (reason) this.lastError = reason
    if (this.pingTimer !== null) this.timers.clearInterval(this.pingTimer)
    this.pingTimer = null
    const wasUp = this.up
    this.up = false
    if (wasUp) this.onStatus(false)
    this._retryLater()
  }

  _retryLater () {
    if (this.closed || this.retryTimer !== null) return
    this.retryTimer = this.timers.setTimeout(() => {
      this.retryTimer = null
      this._connect()
    }, RETRY_MS)
  }

  _raw (bytes) {
    try {
      this.ws?.send(bytes)
      return true
    } catch {
      return false
    }
  }

  _sub (topic) {
    this.packetId = (this.packetId % 65535) + 1
    this._raw(encodeSubscribe(this.packetId, topic))
  }

  subscribe (topic) {
    this.topics.add(topic)
    if (this.up) this._sub(topic)
  }

  publish (topic, payload) {
    if (!this.up) return false
    return this._raw(encodePublish(topic, payload))
  }

  close () {
    this.closed = true
    if (this.retryTimer !== null) this.timers.clearTimeout(this.retryTimer)
    this.retryTimer = null
    const ws = this.ws
    if (ws) {
      ws.onclose = null
      try {
        ws.close()
      } catch {
        // Redan stängd.
      }
    }
    this.ws = null
    if (this.pingTimer !== null) this.timers.clearInterval(this.pingTimer)
    this.pingTimer = null
    this.up = false
  }
}
