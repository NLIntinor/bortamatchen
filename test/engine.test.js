import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as E from '../js/engine.js'
import { STAGES } from '../js/data/stages.js'

let n = 0
const ev = (t, o = {}, dev = 'd') => ({ id: `${dev}:${++n}`, ts: n, t, ...o })
const car = (c) => ev('car', { car: c, name: 'Bil ' + c, emoji: '🚗' })
const person = (pid, c, facts = ['f1', 'f2', 'f3']) => ev('person', { pid, name: 'N' + pid, car: c, facts })
const ans = (c, card, ok = true, s = 1) => ev('ans', { car: c, card, ok, s })

test('derive är oberoende av i vilken ordning händelserna kommit', () => {
  const list = [car('A'), car('B'), person('p', 'A'), ans('A', 'quiz:1'), ev('tile', { car: 'A', s: 1, i: 0, on: true }), ev('line', { car: 'B', s: 1, x: 'rad' }), ev('stage', { car: 'A', s: 1 })]
  assert.deepEqual(E.derive(list), E.derive(list.slice().reverse()))
})

test('person: senaste uppgiften gäller, så man kan byta bil', () => {
  const s = E.derive([car('A'), car('B'), person('p', 'A'), person('p', 'B', ['nytt'])])
  assert.equal(s.people.p.car, 'B')
  assert.deepEqual(s.people.p.facts, ['nytt'])
})

test('första svaret på ett kort gäller', () => {
  const s = E.derive([car('A'), ans('A', 'quiz:1', false), ans('A', 'quiz:1', true)])
  assert.equal(s.ans.A['quiz:1'].ok, false)
})

test('trasiga händelser fäller inte spelet', () => {
  const s = E.derive([ev('car'), ev('person', { pid: 4 }), ev('person', { pid: 'p', name: 'x', car: 'A', facts: 'nej' }), ev('ans'), ev('tile', { car: 'A' }), ev('line', { car: 'A', x: 5 }), ev('lie', { items: 1 }), ev('pepp'), ev('mem'), ev('hide'), ev('stage', { car: 'A', s: 99 }), ev('okänd'), ev('ans', { car: '__proto__', card: 'x', s: 1 })])
  assert.deepEqual(Object.keys(s.cars), [])
  assert.deepEqual(s.people.p.facts, [])
  assert.equal(E.stageOf(s, 'A'), 0)
})

test('dolda bidrag försvinner för alla', () => {
  const l = ev('line', { car: 'A', s: 1, x: 'fult' })
  assert.equal(E.derive([car('A'), l]).lines.length, 1)
  assert.equal(E.derive([car('A'), l, ev('hide', { ref: l.id })]).lines.length, 0)
})

test('målen kräver flera bilar', () => {
  const one = [car('A'), car('B')]
  for (let i = 0; i < 20; i++) one.push(ans('A', 'quiz:' + i))
  assert.equal(E.goals(E.derive(one), 1).find((g) => g.id === 'spel').done, false)
  assert.equal(E.goals(E.derive([...one, ans('B', 'quiz:1')]), 1).find((g) => g.id === 'spel').done, true)
})

test('spaning: samma ruta räknas en gång och kan tas tillbaka', () => {
  const l = [car('A'), car('B')]
  for (let i = 0; i < 5; i++) for (const c of ['A', 'B']) l.push(ev('tile', { car: c, s: 2, i, on: true }))
  const g = (x) => E.goals(E.derive(x), 2).find((q) => q.id === 'spana5')
  assert.deepEqual([g(l).have, g(l).done], [5, true])
  l.push(ev('tile', { car: 'A', s: 2, i: 0, on: false }))
  assert.equal(g(l).have, 5)
  l.push(ev('tile', { car: 'B', s: 2, i: 0, on: false }))
  assert.equal(g(l).have, 4)
})

test('överhoppade kort ger inget', () => {
  const l = [car('A'), car('B')]
  for (let i = 0; i < 30; i++) l.push(ev('ans', { car: i % 2 ? 'A' : 'B', card: 'snack:' + i, s: 1, skip: true }))
  assert.equal(E.goals(E.derive(l), 1).find((g) => g.id === 'spel').have, 0)
})

test('nästa kort: aldrig samma två gånger, aldrig från senare etapper, och hela spelet räcker', () => {
  const events = [car('A'), car('B')]
  const seen = new Set()
  let prev = ''
  let same = 0
  for (const st of STAGES.filter((s) => s.kind === 'leg')) {
    for (;;) {
      const s = E.derive(events)
      const c = E.nextCard(s, 'A', st.i)
      if (!c) break
      assert.ok(!seen.has(c.id), c.id)
      if (c.type === prev) same += 1
      prev = c.type
      seen.add(c.id)
      events.push(ans('A', c.id, true, st.i))
    }
  }
  assert.ok(seen.size >= 550, String(seen.size))
  assert.ok(same < seen.size * 0.05, 'samma sort direkt efter varandra: ' + same)
})

test('kort som hanns med spelas senare, och redan sedda kort undviks', () => {
  const s = E.derive([car('A')])
  const first = E.nextCard(s, 'A', 1)
  assert.notEqual(E.nextCard(s, 'A', 1, { seen: new Set([first.id]) }).id, first.id)
  const last = STAGES.filter((x) => x.kind === 'leg').at(-1).i
  const events = [car('A')]
  let got = false
  for (let i = 0; i < 700 && !got; i++) {
    const c = E.nextCard(E.derive(events), 'A', last)
    if (!c) break
    got = c.id === first.id
    events.push(ans('A', c.id, true, last))
  }
  assert.ok(got)
})

test('man kan välja sort själv', () => {
  const s = E.derive([car('A')])
  assert.equal(E.nextCard(s, 'A', 1, { type: 'snack' }).type, 'snack')
  assert.equal(E.nextCard(s, 'A', 1, { type: 'minns' }), null)
})

test('vem-kort handlar bara om folk i andra bilar och har rätt svar bland alternativen', () => {
  const s = E.derive([car('A'), car('B'), person('p1', 'A'), person('p2', 'B'), person('p3', 'B'), person('p4', 'B'), person('p5', 'B'), person('p6', 'B')])
  const cards = E.socialCards(s, 'A', 1).filter((c) => c.type === 'vem')
  assert.equal(cards.length, 15)
  for (const c of cards) {
    assert.ok(!c.id.includes('p1'))
    assert.equal(c.options.length, 4)
    assert.equal(c.options[c.correct], 'N' + c.id.split(':')[1])
  }
})

test('social: lögner från andra bilar visas och pepp fördelas jämnt men först på hemresan', () => {
  const l = [car('A'), car('B'), ...['1', '2', '3'].map((i) => person('p' + i, 'B', [])), ev('lie', { car: 'B', who: 'Åsa', items: ['a', 'b', 'c'], lie: 1 })]
  assert.deepEqual(E.socialCards(E.derive(l), 'A', 1).map((c) => c.type), ['lie'])
  assert.equal(E.socialCards(E.derive(l), 'B', 1).filter((c) => c.type === 'lie').length, 0)
  const home = STAGES.find((s) => s.kind === 'leg' && s.home).i
  const got = {}
  for (let i = 0; i < 6; i++) {
    const c = E.socialCards(E.derive(l), 'A', home).find((x) => x.type === 'pepp')
    got[c.pid] = (got[c.pid] ?? 0) + 1
    l.push(ev('pepp', { car: 'A', pid: c.pid, x: 'bra' }), ans('A', c.id, true, home))
  }
  assert.deepEqual(got, { p1: 2, p2: 2, p3: 2 })
})

test('sociala kort blandas in så fort det finns några', () => {
  const l = [car('A'), car('B'), person('p2', 'B'), person('p3', 'B')]
  const types = []
  for (let i = 0; i < 12; i++) {
    const c = E.nextCard(E.derive(l), 'A', 1)
    types.push(c.type)
    l.push(ans('A', c.id))
  }
  assert.equal(types.filter((t) => t === 'vem').length, 3)
})

test('tidslinjen: rätt placerade kort sparas, plats kontrolleras', () => {
  const s = E.derive([car('A')])
  const tl = E.timeline(s, 'A')
  assert.equal(tl.length, 1)
  assert.equal(E.fits(tl, 0, tl[0].year - 1), true)
  assert.equal(E.fits(tl, 0, tl[0].year + 1), false)
  assert.equal(E.fits(tl, 1, tl[0].year), true)
})

test('närmast: 20 procents marginal', () => {
  assert.equal(E.nearOk(100, 80), true)
  assert.equal(E.nearOk(100, 79), false)
  assert.equal(E.nearOk(3, 3), true)
})

test('ramsan visar bara sista ordet på raden före', () => {
  const l = [car('A'), ev('line', { car: 'A', s: 1, x: 'Vi åker mot Uppsala i natt!' })]
  assert.equal(E.lastWord(E.derive(l), 1), 'natt')
  assert.equal(E.lastWord(E.derive([]), 1), '')
})

test('ramsan ned och hem hålls isär och avslöjas först vid målet', () => {
  const home = STAGES.find((s) => s.home && s.kind === 'leg').i
  const l = [car('A'), ev('line', { car: 'A', s: 1, x: 'ner' }), ev('line', { car: 'A', s: home, x: 'hem' })]
  const s = E.derive(l)
  assert.deepEqual(E.verses(s, 1).map((x) => x.x), ['ner'])
  assert.deepEqual(E.verses(s, home).map((x) => x.x), ['hem'])
  assert.equal(E.revealed(1, 7), false)
  assert.equal(E.revealed(1, 8), true)
  assert.equal(E.revealed(home, home), false)
  assert.equal(E.revealed(home, STAGES.length - 1), true)
})

test('etappens resultat: laget mot motståndaren', () => {
  const r = E.result(E.derive([car('A')]), 1)
  assert.deepEqual([r.us, r.them, r.won], [0, 3, false])
})

test('ny resa: senaste giltiga erbjudandet gäller och kan tas bort', () => {
  const m = (room, o = {}) => ev('moved', { room, key: 'k'.repeat(22), keep: true, ...o })
  const a = m('AAAAAAAA')
  const b = m('BBBBBBBB')
  assert.equal(E.derive([a, b]).moved.room, 'BBBBBBBB')
  assert.equal(E.derive([a, b, ev('hide', { ref: b.id })]).moved.room, 'AAAAAAAA')
  assert.equal(E.derive([]).moved, null)
  for (const bad of [m('kort'), m('AAAAAAAA', { key: 'x' }), m(5), m('AAAA"><AA')]) assert.equal(E.derive([bad]).moved, null)
})

test('ny resa tar med bilar och personer men inget annat, eller ingenting alls', () => {
  const s = E.derive([car('A'), person('p', 'A'), ans('A', 'quiz:1'), ev('stage', { car: 'A', s: 3 }), ev('line', { car: 'A', s: 1, x: 'rad' })])
  const next = E.derive(E.carryOver(s, true).map((d) => ev(d.t, d)))
  assert.deepEqual(next.cars, s.cars)
  assert.deepEqual(next.people.p.facts, ['f1', 'f2', 'f3'])
  assert.equal(E.stageOf(next, 'A'), 0)
  assert.equal(next.lines.length, 0)
  assert.equal(E.goals(next, 1).every((g) => g.have === 0), true)
  assert.deepEqual(E.carryOver(s, false), [])
})
