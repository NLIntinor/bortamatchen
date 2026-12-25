// Allt som händer i spelet är händelser som bara läggs till, aldrig ändras.
// Varje mobil har alla den känner till och för dem vidare. Därför behövs ingen
// värd, och en bil som varit utan täckning kommer ikapp av sig själv.
//
// Två meddelanden: 'ev' (händelser) och 'have' (så här långt har jag allt).
// Den som ser att avsändaren av 'have' saknar något skickar det, efter en
// slumpad väntan så att inte alla svarar samtidigt.

const MAX_EVENT = 3000
const CHUNK = 50
const MAX_REPLY = 1000
export const HELLO_MS = 20000

const parseId = (id) => {
  const m = typeof id === 'string' ? /^([\w-]{1,24}):([1-9]\d{0,6})$/.exec(id) : null
  return m && { dev: m[1], seq: Number(m[2]) }
}

export function validEvent (e) {
  return !!e && typeof e === 'object' && !!parseId(e.id) && typeof e.t === 'string' && Number.isFinite(e.ts) && JSON.stringify(e).length <= MAX_EVENT
}

export class Log {
  constructor (dev, saved = []) {
    this.dev = dev
    this.map = new Map()
    this.top = {} // högsta löpnummer per mobil utan luckor före
    this.merge(saved)
  }

  all () {
    return [...this.map.values()]
  }

  has (id) {
    return this.map.has(id)
  }

  /** Lägger till det som är nytt och giltigt. Ger antalet nya. */
  merge (events) {
    let n = 0
    for (const e of Array.isArray(events) ? events : []) {
      if (!validEvent(e) || this.map.has(e.id)) continue
      this.map.set(e.id, e)
      n += 1
      const { dev } = parseId(e.id)
      let top = this.top[dev] ?? 0
      while (this.map.has(`${dev}:${top + 1}`)) top += 1
      this.top[dev] = top
    }
    return n
  }

  add (data, ts) {
    const e = { ...data, id: `${this.dev}:${(this.top[this.dev] ?? 0) + 1}`, ts }
    if (!this.merge([e])) throw new Error('Ogiltig händelse')
    return e
  }

  missingFor (have) {
    return this.all().filter((e) => {
      const { dev, seq } = parseId(e.id)
      return seq > (Number(have[dev]) || 0)
    })
  }

  /** Har den andra något som jag saknar? */
  lacks (have) {
    return Object.entries(have).some(([dev, top]) => Number(top) > (this.top[dev] ?? 0))
  }
}

export class Sync {
  constructor ({ log, send, timers, rand = Math.random, onNew = () => {}, acked = 0 }) {
    Object.assign(this, { log, send, timers, rand, onNew, acked })
    this.pending = new Map()
    this.recent = new Set()
    this.lastHeard = 0
    this.helloSoon = false
    this.count = 0
  }

  _nonce () {
    this.count += 1
    return `${this.log.dev}.${this.count}.${Math.random().toString(36).slice(2, 8)}`
  }

  add (data) {
    const e = this.log.add(data, this.timers.now())
    this.send({ t: 'ev', n: this._nonce(), e: [e] })
    return e
  }

  hello () {
    return this.send({ t: 'have', n: this._nonce(), d: this.log.dev, h: this.log.top })
  }

  /** Egna händelser som ingen annan mobil har bekräftat. */
  waiting () {
    return Math.max(0, (this.log.top[this.log.dev] ?? 0) - this.acked)
  }

  receive (m) {
    if (!m || typeof m !== 'object' || typeof m.n !== 'string' || this.recent.has(m.n)) return
    this.recent.add(m.n)
    if (this.recent.size > 500) this.recent.delete(this.recent.values().next().value)
    this.lastHeard = this.timers.now()
    if (m.t === 'ev' && Array.isArray(m.e)) {
      for (const p of this.pending.values()) for (const e of m.e) p.got.add(e?.id)
      const n = this.log.merge(m.e)
      if (n) this.onNew(n)
    } else if (m.t === 'have' && typeof m.d === 'string' && m.h && typeof m.h === 'object') {
      this._onHave(m.d, m.h)
    }
  }

  _onHave (dev, have) {
    if (dev === this.log.dev) return
    this.acked = Math.max(this.acked, Math.min(Number(have[this.log.dev]) || 0, this.log.top[this.log.dev] ?? 0))
    if (this.log.lacks(have) && !this.helloSoon) {
      this.helloSoon = true
      this.timers.later(() => {
        this.helloSoon = false
        this.hello()
      }, 500 + this.rand() * 1500)
    }
    if (!this.log.missingFor(have).length) return
    const old = this.pending.get(dev)
    if (old) {
      old.have = have
      return
    }
    this.pending.set(dev, { have, got: new Set() })
    this.timers.later(() => this._reply(dev), 100 + this.rand() * 2000)
  }

  _reply (dev) {
    const { have, got } = this.pending.get(dev)
    this.pending.delete(dev)
    const list = this.log.missingFor(have).filter((e) => !got.has(e.id)).slice(0, MAX_REPLY)
    for (let i = 0; i < list.length; i += CHUNK) this.send({ t: 'ev', n: this._nonce(), e: list.slice(i, i + CHUNK) })
  }
}
