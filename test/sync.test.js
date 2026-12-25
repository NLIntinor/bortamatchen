import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Log, Sync } from '../js/sync.js'

/** Låtsasnät där varje mobil kan vara utan täckning; tiden styrs av testet. */
function world () {
  let now = 0
  let jobs = []
  const phones = []
  const timers = { now: () => now, later: (f, ms) => jobs.push({ at: now + ms, f }) }
  const run = (ms) => {
    const end = now + ms
    for (;;) {
      const next = jobs.filter((j) => j.at <= end).sort((a, b) => a.at - b.at)[0]
      if (!next) break
      jobs = jobs.filter((j) => j !== next)
      now = next.at
      next.f()
    }
    now = end
  }
  const phone = (dev) => {
    const p = { dev, online: true, sent: 0, log: new Log(dev) }
    p.sync = new Sync({
      log: p.log,
      timers,
      rand: () => (phones.indexOf(p) + 1) / 10,
      send: (m) => {
        if (!p.online) return false
        p.sent += 1
        const copy = JSON.stringify(m)
        // Varje meddelande kommer två gånger, som via två mäklare.
        for (const q of phones) if (q !== p && q.online) for (let i = 0; i < 2; i++) q.sync.receive(JSON.parse(copy))
        return true
      }
    })
    phones.push(p)
    return p
  }
  return { phone, run, phones }
}
const texts = (p) => p.log.all().map((e) => e.x).sort()

test('nya händelser når alla som har nät', () => {
  const w = world()
  const [a, b] = [w.phone('a'), w.phone('b')]
  a.sync.add({ t: 'x', x: 1 })
  assert.deepEqual(texts(b), [1])
})

test('en bil utan täckning kommer ikapp åt båda hållen', () => {
  const w = world()
  const [a, b] = [w.phone('a'), w.phone('b')]
  b.online = false
  a.sync.add({ t: 'x', x: 1 })
  b.sync.add({ t: 'x', x: 2 })
  assert.deepEqual(texts(b), [2])
  b.online = true
  b.sync.hello()
  w.run(10000)
  assert.deepEqual(texts(a), [1, 2])
  assert.deepEqual(texts(b), [1, 2])
})

test('en tredje mobil för vidare händelser från en som försvunnit', () => {
  const w = world()
  const [a, b, c] = [w.phone('a'), w.phone('b'), w.phone('c')]
  c.online = false
  a.sync.add({ t: 'x', x: 1 })
  a.online = false
  c.online = true
  c.sync.hello()
  w.run(10000)
  assert.deepEqual(texts(c), [1])
  assert.ok(b.sent > 0)
})

test('bara en svarar när flera kan hjälpa till', () => {
  const w = world()
  const ps = Array.from({ length: 8 }, (_, i) => w.phone('p' + i))
  const late = ps[7]
  late.online = false
  for (let i = 0; i < 5; i++) ps[0].sync.add({ t: 'x', x: i })
  late.online = true
  const before = ps.reduce((n, p) => n + p.sent, 0)
  late.sync.hello()
  w.run(10000)
  assert.equal(late.log.all().length, 5)
  assert.ok(ps.reduce((n, p) => n + p.sent, 0) - before <= 4)
})

test('många händelser skickas i lagom stora delar', () => {
  const w = world()
  const [a, b] = [w.phone('a'), w.phone('b')]
  b.online = false
  for (let i = 0; i < 700; i++) a.sync.add({ t: 'x', x: i })
  b.online = true
  b.sync.hello()
  w.run(10000)
  assert.equal(b.log.all().length, 700)
})

test('luckor i följden fylls även om senare händelser redan kommit', () => {
  const w = world()
  const [a, b] = [w.phone('a'), w.phone('b')]
  b.online = false
  a.sync.add({ t: 'x', x: 1 })
  b.online = true
  a.sync.add({ t: 'x', x: 2 })
  assert.deepEqual(texts(b), [2])
  b.sync.hello()
  w.run(10000)
  assert.deepEqual(texts(b), [1, 2])
})

test('waiting räknar egna händelser som ingen annan bekräftat', () => {
  const w = world()
  const [a, b] = [w.phone('a'), w.phone('b')]
  a.online = false
  a.sync.add({ t: 'x', x: 1 })
  assert.equal(a.sync.waiting(), 1)
  a.online = true
  a.sync.hello()
  w.run(10000)
  b.sync.hello()
  assert.equal(a.sync.waiting(), 0)
})

test('loggen överlever sparning och två flikar krockar inte', () => {
  const l = new Log('a')
  l.add({ t: 'x', x: 1 }, 5)
  const tab = new Log('a', JSON.parse(JSON.stringify(l.all())))
  tab.add({ t: 'x', x: 2 }, 6)
  l.merge(tab.all())
  l.add({ t: 'x', x: 3 }, 7)
  assert.deepEqual(l.all().map((e) => e.id), ['a:1', 'a:2', 'a:3'])
})

test('skräp från nätet ignoreras', () => {
  const l = new Log('a')
  assert.equal(l.merge([null, 1, {}, { id: 'x' }, { id: 'b:0', t: 'x', ts: 1 }, { id: 'b:1', t: 5, ts: 1 }, { id: 'b:1', t: 'x', ts: 'nu' }, { id: 'b:1', t: 'x', ts: 1, x: 'y'.repeat(5000) }]), 0)
  const s = new Sync({ log: l, send: () => true, timers: { now: () => 0, later () {} } })
  for (const m of [null, 5, {}, { t: 'have' }, { t: 'have', n: 'q', d: 'b', h: null }, { t: 'ev', n: 'w', e: 'hej' }]) s.receive(m)
  assert.equal(l.all().length, 0)
})
