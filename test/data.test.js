import { test } from 'node:test'
import assert from 'node:assert/strict'
import { STAGES } from '../js/data/stages.js'
import { BANKS, TILES } from '../js/data/index.js'
import { PLAN, CARDS, MINUTES } from '../js/plan.js'

const legs = STAGES.filter((s) => s.kind === 'leg')
const norm = (x) => JSON.stringify(x).toLowerCase()

test('14 etapper som hänger ihop, ned och hem', () => {
  assert.equal(legs.length, 14)
  STAGES.forEach((s, i) => assert.equal(s.i, i))
  for (let i = 1; i < 7; i++) assert.equal(legs[i].from, legs[i - 1].to)
  for (let i = 8; i < 14; i++) assert.equal(legs[i].from, legs[i - 1].to)
  assert.equal(new Set(legs.map((l) => l.opponent)).size, 14)
  assert.equal(new Set(legs.map((l) => l.twist)).size, 14)
  for (const l of legs) assert.ok(l.report.length > 10 && l.icon)
})

test('innehållet räcker i minst 14 timmar även utan lagets egna kort', () => {
  const total = Object.values(CARDS).reduce((m, c) => m + MINUTES[c.type], 0)
  assert.ok(total >= 14 * 60, `${total} minuter`)
})

test('varje etapp har minst 50 minuter och minst sex sorter', () => {
  for (const l of legs) {
    const min = PLAN[l.i].reduce((m, id) => m + MINUTES[CARDS[id].type], 0)
    assert.ok(min >= 50, `${l.from}: ${min}`)
    assert.ok(new Set(PLAN[l.i].map((id) => CARDS[id].type)).size >= 6)
  }
})

test('nya sorter dyker upp under resan', () => {
  const seen = new Set()
  let news = 0
  for (const l of legs) {
    const fresh = PLAN[l.i].map((id) => CARDS[id].type).filter((t) => !seen.has(t))
    if (fresh.length) news += 1
    fresh.forEach((t) => seen.add(t))
  }
  assert.ok(news >= 5, String(news))
})

test('varje kort finns på exakt en etapp', () => {
  const all = Object.values(PLAN).flat()
  assert.equal(new Set(all).size, all.length)
  assert.equal(all.length, Object.keys(CARDS).length)
})

test('inga dubbletter i någon bank', () => {
  for (const [type, list] of Object.entries(BANKS)) {
    const keys = list.map((x) => norm(Array.isArray(x) ? x[0] : x))
    const dup = keys.filter((k, i) => keys.indexOf(k) !== i)
    assert.deepEqual(dup, [], type)
  }
  assert.equal(new Set(TILES).size, TILES.length)
  assert.equal(TILES.length, 14 * 9)
})

test('quiz och rebus har fyra olika alternativ', () => {
  for (const t of ['quiz', 'rebus']) {
    for (const q of BANKS[t]) {
      assert.equal(new Set(q.slice(1, 5)).size, 4, q[0])
      assert.ok(q.slice(1, 5).every((x) => typeof x === 'string' && x), q[0])
    }
  }
})

test('övriga banker har rätt form', () => {
  for (const [q, a, u] of BANKS.near) assert.ok(q && Number.isInteger(a) && typeof u === 'string', q)
  for (const [q, y] of BANKS.tid) assert.ok(q && Number.isInteger(y) && y > 1000 && y < 2027, q)
  for (const w of BANKS.ord) assert.ok(w.length === 5 && !w.slice(1).some((f) => f.toLowerCase() === w[0].toLowerCase()), w[0])
  for (const x of [...BANKS.hellre, ...BANKS.myst]) assert.equal(x.length, 2)
  for (const x of BANKS.story) assert.equal(x.length, 4)
  for (const t of ['snack', 'uppdrag', 'tre', 'minns']) assert.ok(BANKS[t].every((x) => typeof x === 'string' && x.length > 5), t)
})

test('årtal avslöjas inte i tidslinjens text', () => {
  for (const [q, y] of BANKS.tid) assert.ok(!q.includes(String(y)), q)
})
