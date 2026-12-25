import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as M from '../js/mqtt.js'

const bytes = (...a) => Uint8Array.from(a)
const str = (s) => [...new TextEncoder().encode(s)]

test('CONNECT-paketet följer MQTT 3.1.1', () => {
  const p = M.encodeConnect('abc', 30)
  assert.deepEqual([...p], [0x10, 15, 0, 4, ...str('MQTT'), 4, 2, 0, 30, 0, 3, ...str('abc')])
})

test('SUBSCRIBE-paketet har paket-id, ämne och QoS 0', () => {
  const p = M.encodeSubscribe(7, 'a/b')
  assert.deepEqual([...p], [0x82, 8, 0, 7, 0, 3, ...str('a/b'), 0])
})

test('PUBLISH-paketet har ämne och nyttolast', () => {
  const p = M.encodePublish('a/b', 'hej')
  assert.deepEqual([...p], [0x30, 8, 0, 3, ...str('a/b'), ...str('hej')])
})

test('långa paket får flerbytes längdfält', () => {
  const p = M.encodePublish('t', 'x'.repeat(200))
  // 2 + 1 + 200 = 203 = 0xCB 0x01
  assert.deepEqual([...p.slice(0, 3)], [0x30, 0xcb, 0x01])
  assert.equal(p.length, 3 + 203)
  const big = M.encodePublish('t', 'x'.repeat(20000))
  const [pkt] = new M.Parser().push(big)
  assert.equal(M.decodePublish(pkt).payload.length, 20000)
})

test('PUBLISH går runt med åäö och emoji', () => {
  const [pkt] = new M.Parser().push(M.encodePublish('rum/ÅÄÖ', 'God jul 🎅 åäö'))
  assert.equal(pkt.type, 3)
  assert.deepEqual(M.decodePublish(pkt), { topic: 'rum/ÅÄÖ', payload: 'God jul 🎅 åäö' })
})

test('parsern klarar flera paket i samma block', () => {
  const a = M.encodePublish('t', 'ett')
  const b = M.encodePublish('t', 'två')
  const joined = new Uint8Array(a.length + b.length + 2)
  joined.set(a)
  joined.set(b, a.length)
  joined.set([0xd0, 0], a.length + b.length)
  const pkts = new M.Parser().push(joined)
  assert.deepEqual(pkts.map((p) => p.type), [3, 3, 13])
  assert.equal(M.decodePublish(pkts[1]).payload, 'två')
})

test('parsern klarar paket som delats upp, även mitt i längdfältet', () => {
  const p = M.encodePublish('t', 'y'.repeat(300))
  for (const cut of [1, 2, 3, 50, p.length - 1]) {
    const parser = new M.Parser()
    assert.deepEqual(parser.push(p.slice(0, cut)), [], 'cut ' + cut)
    const pkts = parser.push(p.slice(cut))
    assert.equal(pkts.length, 1)
    assert.equal(M.decodePublish(pkts[0]).payload.length, 300)
  }
})

// ---- Klienten mot en låtsas-WebSocket ----

class FakeSocket {
  static all = []
  constructor (url, protocols) {
    this.url = url
    this.protocols = protocols
    this.sent = []
    this.readyState = 0
    FakeSocket.all.push(this)
  }

  send (data) {
    this.sent.push(new Uint8Array(data))
  }

  close () {
    this.readyState = 3
    this.onclose?.({})
  }

  open () {
    this.readyState = 1
    this.onopen?.({})
  }

  recv (u8) {
    this.onmessage?.({ data: u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) })
  }

  types () {
    return this.sent.map((p) => p[0] >> 4)
  }
}

function fakeTimers () {
  const list = []
  return {
    list,
    setTimeout: (fn, ms) => list.push({ fn, ms, once: true }) - 1,
    setInterval: (fn, ms) => list.push({ fn, ms }) - 1,
    clearTimeout: (id) => (list[id] = null),
    clearInterval: (id) => (list[id] = null),
    /** Kör alla väntande engångstimrar. */
    flush () {
      const due = list.map((t, i) => [t, i]).filter(([t]) => t && t.once)
      for (const [t, i] of due) {
        list[i] = null
        t.fn()
      }
    },
    intervals () {
      return list.filter((t) => t && !t.once)
    }
  }
}

function client (extra = {}) {
  FakeSocket.all = []
  const timers = fakeTimers()
  const got = []
  const status = []
  const c = new M.MqttClient({
    url: 'wss://example.invalid/mqtt',
    clientId: 'test1',
    WebSocketImpl: FakeSocket,
    timers,
    onMessage: (topic, payload) => got.push([topic, payload]),
    onStatus: (up) => status.push(up),
    ...extra
  })
  return { c, timers, got, status, sock: () => FakeSocket.all.at(-1) }
}

const CONNACK = bytes(0x20, 2, 0, 0)

test('klienten ansluter med underprotokollet mqtt och skickar CONNECT', () => {
  const { sock } = client()
  assert.deepEqual(sock().protocols, ['mqtt'])
  assert.equal(sock().binaryType, 'arraybuffer')
  assert.deepEqual(sock().sent, [])
  sock().open()
  assert.deepEqual(sock().types(), [1])
})

test('prenumerationer skickas först efter CONNACK och status blir uppe', () => {
  const { c, sock, status } = client()
  c.subscribe('rum/x')
  sock().open()
  assert.deepEqual(sock().types(), [1])
  assert.deepEqual(status, [])
  sock().recv(CONNACK)
  assert.deepEqual(sock().types(), [1, 8])
  assert.deepEqual(status, [true])
  c.subscribe('rum/y')
  assert.deepEqual(sock().types(), [1, 8, 8])
})

test('nekad anslutning (CONNACK med felkod) räknas inte som uppe', () => {
  const { sock, status } = client()
  sock().open()
  sock().recv(bytes(0x20, 2, 0, 5))
  assert.deepEqual(status, [])
})

test('inkommande PUBLISH lämnas till onMessage', () => {
  const { sock, got } = client()
  sock().open()
  sock().recv(CONNACK)
  sock().recv(M.encodePublish('rum/x', '{"a":1}'))
  assert.deepEqual(got, [['rum/x', '{"a":1}']])
})

test('publish skickar bara när anslutningen är uppe och säger om det gick', () => {
  const { c, sock } = client()
  assert.equal(c.publish('t', 'tidigt'), false)
  sock().open()
  sock().recv(CONNACK)
  assert.equal(c.publish('t', 'nu'), true)
  assert.deepEqual(sock().types(), [1, 3])
})

test('tappad anslutning ger status nere, återanslutning och ny prenumeration', () => {
  const { c, sock, status, timers } = client()
  c.subscribe('rum/x')
  sock().open()
  sock().recv(CONNACK)
  const first = sock()
  first.close()
  assert.deepEqual(status, [true, false])
  assert.equal(FakeSocket.all.length, 1, 'väntar innan nytt försök')
  timers.flush()
  assert.equal(FakeSocket.all.length, 2)
  sock().open()
  sock().recv(CONNACK)
  assert.deepEqual(sock().types(), [1, 8])
  assert.deepEqual(status, [true, false, true])
})

test('misslyckad anslutning försöker igen', () => {
  const { sock, timers } = client()
  sock().onerror?.({})
  sock().close()
  timers.flush()
  assert.equal(FakeSocket.all.length, 2)
})

test('WebSocket-konstruktor som kastar fäller inte klienten', () => {
  FakeSocket.all = []
  const timers = fakeTimers()
  let n = 0
  class Throwing {
    constructor () {
      n++
      throw new Error('blockerad')
    }
  }
  const c = new M.MqttClient({ url: 'wss://x', clientId: 'a', WebSocketImpl: Throwing, timers, onMessage () {}, onStatus () {} })
  assert.equal(c.up, false)
  assert.equal(n, 1)
  timers.flush()
  assert.equal(n, 2)
})

test('keepalive skickar PINGREQ medan anslutningen är uppe', () => {
  const { sock, timers } = client()
  sock().open()
  sock().recv(CONNACK)
  const [iv] = timers.intervals()
  assert.ok(iv, 'ett intervall ska finnas')
  iv.fn()
  assert.deepEqual(sock().types(), [1, 12])
})

test('close stänger utan att återansluta', () => {
  const { c, sock, timers } = client()
  sock().open()
  sock().recv(CONNACK)
  c.close()
  timers.flush()
  assert.equal(FakeSocket.all.length, 1)
  assert.equal(timers.intervals().length, 0)
})

test('en server som slutar svara på ping kopplas ner och ansluts på nytt', () => {
  const { sock, timers, status } = client()
  sock().open()
  sock().recv(CONNACK)
  const [iv] = timers.intervals()
  iv.fn() // ping 1, inget svar
  iv.fn() // ping 2, fortfarande inget svar -> ge upp
  assert.equal(status.at(-1), false)
  timers.flush()
  assert.equal(FakeSocket.all.length, 2)
})

test('PINGRESP håller anslutningen vid liv', () => {
  const { sock, timers, status } = client()
  sock().open()
  sock().recv(CONNACK)
  const [iv] = timers.intervals()
  for (let i = 0; i < 5; i++) {
    iv.fn()
    sock().recv(bytes(0xd0, 0))
  }
  assert.equal(status.at(-1), true)
  assert.equal(FakeSocket.all.length, 1)
})

test('probe: en död anslutning upptäcks på några sekunder när mobilen vaknar', () => {
  const { c, sock, timers, status } = client()
  sock().open()
  sock().recv(CONNACK)
  c.probe()
  assert.deepEqual(sock().types(), [1, 12])
  timers.flush() // inget PINGRESP kom inom tidsgränsen
  assert.equal(status.at(-1), false)
  timers.flush()
  assert.equal(FakeSocket.all.length, 2)
})

test('probe: en levande anslutning lämnas ifred', () => {
  const { c, sock, timers, status } = client()
  sock().open()
  sock().recv(CONNACK)
  c.probe()
  sock().recv(bytes(0xd0, 0))
  timers.flush()
  assert.equal(status.at(-1), true)
  assert.equal(FakeSocket.all.length, 1)
})

test('probe: nere eller stängd klient gör ingenting', () => {
  const { c, sock, timers } = client()
  c.probe()
  assert.deepEqual(sock().sent, [])
  c.close()
  c.probe()
  timers.flush()
  assert.equal(FakeSocket.all.length, 1)
})

test('CONNECT med användarnamn och lösenord sätter flaggorna och lägger dem sist', () => {
  const p = M.encodeConnect('abc', 30, { username: 'u', password: 'pw' })
  assert.deepEqual([...p], [0x10, 22, 0, 4, ...str('MQTT'), 4, 0xc2, 0, 30, 0, 3, ...str('abc'), 0, 1, ...str('u'), 0, 2, ...str('pw')])
})

test('klienten loggar in med angivna uppgifter', () => {
  const { sock } = client({ username: 'public', password: 'hemligt' })
  sock().open()
  const sent = sock().sent[0]
  assert.equal(sent[9], 0xc2)
  assert.ok(new TextDecoder().decode(sent).endsWith('hemligt'))
})

test('diagnos: klienten berättar hur långt anslutningen kommit och varför den föll', () => {
  const { c, sock, timers } = client()
  assert.deepEqual(c.diag(), { up: false, tries: 1, stage: 'ansluter', lastError: '' })
  sock().open()
  assert.equal(c.diag().stage, 'öppen, väntar på svar')
  sock().recv(CONNACK)
  assert.deepEqual(c.diag(), { up: true, tries: 1, stage: 'uppe', lastError: '' })
  sock().readyState = 3
  sock().onclose({ code: 1006 })
  assert.deepEqual(c.diag(), { up: false, tries: 1, stage: 'nere', lastError: 'stängd (kod 1006) efter att ha varit uppe' })
  timers.flush()
  assert.equal(c.diag().tries, 2)
  sock().onclose({ code: 1015 })
  assert.equal(c.diag().lastError, 'stängd (kod 1015) innan anslutningen öppnades')
  timers.flush()
  sock().open()
  sock().onclose({ code: 1000 })
  assert.equal(c.diag().lastError, 'stängd (kod 1000) innan servern svarade')
  timers.flush()
  sock().open()
  sock().recv(bytes(0x20, 2, 0, 5))
  assert.equal(c.diag().lastError, 'servern nekade inloggningen (kod 5)')
})

test('diagnos: fel när WebSocket inte går att skapa sparas', () => {
  const timers = fakeTimers()
  class Throwing {
    constructor () {
      throw new Error('blockerad av webbläsaren')
    }
  }
  const c = new M.MqttClient({ url: 'wss://x', clientId: 'a', WebSocketImpl: Throwing, timers, onMessage () {}, onStatus () {} })
  assert.equal(c.diag().lastError, 'kunde inte skapas: blockerad av webbläsaren')
  assert.equal(c.diag().stage, 'nere')
})

test('en anslutning som hänger utan svar ges upp och görs om', () => {
  const { c, sock, timers, status } = client()
  sock().open() // öppen, men servern svarar aldrig på CONNECT
  timers.flush()
  assert.equal(c.diag().lastError, 'inget svar inom 10 s')
  assert.deepEqual(status, [])
  timers.flush()
  assert.equal(FakeSocket.all.length, 2)
})

test('en anslutning som kommit upp rörs inte av väntetiden', () => {
  const { sock, timers, status } = client()
  sock().open()
  sock().recv(CONNACK)
  timers.flush()
  assert.deepEqual(status, [true])
  assert.equal(FakeSocket.all.length, 1)
})
