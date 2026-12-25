// Spelreglerna. Ren logik: hela läget räknas fram ur händelserna, så alla
// mobiler med samma händelser ser samma sak, oavsett i vilken ordning de kom.
import { STAGES, CUP, END } from './data/stages.js'
import { PLAN, CARDS, LEGS, UNLOCK, hash, shuffled } from './plan.js'

export const MAX_TEXT = 200
const isId = (x) => typeof x === 'string' && /^[\w:-]{1,60}$/.test(x) && !x.startsWith('__')
const text = (x, max = MAX_TEXT) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const isStage = (x) => Number.isInteger(x) && x >= 0 && x <= END
const dict = () => Object.create(null)

export function derive (events) {
  const s = { cars: dict(), people: dict(), stage: dict(), ans: dict(), tiles: dict(), lines: [], lies: [], pepps: [], mems: [], feed: [], moved: null }
  const sorted = events.slice().sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1))
  const hidden = new Set(sorted.filter((e) => e.t === 'hide').map((e) => e.ref))
  for (const e of sorted) {
    if (hidden.has(e.id)) continue
    if (e.t === 'person') {
      if (!isId(e.pid) || !text(e.name)) continue
      const facts = Array.isArray(e.facts) ? e.facts.map((f) => text(f)).filter(Boolean).slice(0, 5) : []
      if (!s.people[e.pid]) s.feed.push(e)
      s.people[e.pid] = { pid: e.pid, name: text(e.name, 20), car: isId(e.car) ? e.car : '', facts, ref: e.id }
      continue
    }
    if (e.t === 'moved') {
      if (/^[\w-]{8}$/.test(e.room) && /^[\w-]{22}$/.test(e.key)) s.moved = { id: e.id, room: e.room, key: e.key, keep: e.keep === true }
      continue
    }
    if (!isId(e.car)) continue
    if (e.t === 'car') {
      if (!text(e.name)) continue
      s.cars[e.car] = { car: e.car, name: text(e.name, 20), emoji: text(e.emoji, 8) || '🚗' }
      s.feed.push(e)
    } else if (e.t === 'stage' && isStage(e.s)) {
      s.stage[e.car] = e.s
      s.feed.push(e)
    } else if (e.t === 'ans' && isId(e.card) && isStage(e.s)) {
      const mine = (s.ans[e.car] ??= dict())
      mine[e.card] ??= { v: e.v ?? null, ok: e.ok === true, skip: e.skip === true, s: e.s, ts: e.ts }
    } else if (e.t === 'tile' && isStage(e.s) && Number.isInteger(e.i) && e.i >= 0 && e.i < 9) {
      const tile = ((s.tiles[e.s] ??= dict())[e.i] ??= [])
      const at = tile.indexOf(e.car)
      if (e.on && at < 0) {
        tile.push(e.car)
        if (tile.length === 1) s.feed.push(e)
      } else if (!e.on && at >= 0) tile.splice(at, 1)
    } else if (e.t === 'line' && isStage(e.s) && text(e.x)) {
      s.lines.push({ id: e.id, car: e.car, s: e.s, x: text(e.x) })
      s.feed.push(e)
    } else if (e.t === 'lie' && Array.isArray(e.items) && e.items.length === 3 && e.items.every((x) => text(x)) && [0, 1, 2].includes(e.lie)) {
      s.lies.push({ id: e.id, car: e.car, who: text(e.who, 20) || '?', items: e.items.map((x) => text(x)), lie: e.lie })
      s.feed.push(e)
    } else if (e.t === 'pepp' && isId(e.pid) && text(e.x)) {
      s.pepps.push({ id: e.id, car: e.car, pid: e.pid, x: text(e.x, 300) })
    } else if (e.t === 'mem' && text(e.x)) {
      s.mems.push({ id: e.id, car: e.car, x: text(e.x, 300) })
      s.feed.push(e)
    }
  }
  s.feed = s.feed.slice(-40).reverse()
  return s
}

/** Det som följer med till en ny resa: bilar och personer, eller ingenting. */
export function carryOver (s, keep) {
  if (!keep) return []
  return [
    ...Object.values(s.cars).map((c) => ({ t: 'car', ...c })),
    ...Object.values(s.people).map(({ pid, name, car, facts }) => ({ t: 'person', pid, name, car, facts }))
  ]
}

export const stageOf = (s, car) => s.stage[car] ?? 0
const isHome = (st) => st > CUP

// ---------- Kort ----------

export function socialCards (s, car, st) {
  const out = []
  const others = Object.values(s.people).filter((p) => p.car !== car)
  const names = [...new Set(others.map((p) => p.name))]
  for (const l of s.lies) if (l.car !== car) out.push({ id: `lie:${l.id}`, type: 'lie', who: l.who, options: l.items, correct: l.lie, car: l.car })
  for (const p of others) {
    const wrong = names.filter((n) => n !== p.name)
    if (!wrong.length) continue
    p.facts.forEach((f, i) => {
      const id = `vem:${p.pid}:${i}`
      const options = shuffled([p.name, ...shuffled(wrong, id + 'x').slice(0, 3)], id)
      out.push({ id, type: 'vem', text: f, options, correct: options.indexOf(p.name) })
    })
  }
  if (isHome(st) && others.length) {
    // Pepp går i första hand till den som har fått minst, så ingen glöms bort.
    const count = (p) => s.pepps.filter((x) => x.pid === p.pid).length
    const mine = (p) => s.pepps.filter((x) => x.pid === p.pid && x.car === car).length
    const p = others.slice().sort((a, b) => mine(a) - mine(b) || count(a) - count(b) || hash(car + a.pid) - hash(car + b.pid))[0]
    const n = Object.keys(s.ans[car] ?? {}).filter((id) => id.startsWith('pepp:')).length
    out.push({ id: `pepp:${n}:${p.pid}`, type: 'pepp', pid: p.pid, name: p.name })
  }
  return out
}

/** Bilens nästa kort: etappens först, sedan sådant som hoppades över tidigare. */
export function nextCard (s, car, st, { type = null, seen = new Set() } = {}) {
  const done = s.ans[car] ?? {}
  const fresh = (id) => !done[id] && !seen.has(id)
  const social = socialCards(s, car, st).filter((c) => fresh(c.id) && (!type || c.type === type))
  if (social.length) {
    const n = Object.keys(done).length
    // Var fjärde kort handlar om folk i de andra bilarna.
    const turn = social.filter((c) => c.type !== 'pepp' || type || n % 8 === 3)
    if (type || n % 4 === 3) {
      const pick = turn.sort((a, b) => (b.type === 'pepp') - (a.type === 'pepp') || (b.type === 'lie') - (a.type === 'lie') || hash(car + a.id) - hash(car + b.id))[0]
      if (pick) return pick
    }
  }
  const legs = LEGS.map((l) => l.i).filter((i) => i <= st).reverse()
  for (const i of legs) {
    const id = PLAN[i].find((x) => fresh(x) && (!type || CARDS[x].type === type))
    if (id) return CARDS[id]
  }
  return null
}

/** Sorter som går att välja just nu. */
export function openTypes (st) {
  const leg = LEGS.filter((l) => l.i <= st).length
  return Object.keys(UNLOCK).filter((t) => leg >= UNLOCK[t])
}

export function cardsLeft (s, car, st) {
  return (PLAN[st] ?? []).filter((id) => !s.ans[car]?.[id]).length
}

/** Bilens tidslinje: ett startkort och de senaste rätt placerade. */
export function timeline (s, car) {
  const right = Object.entries(s.ans[car] ?? {}).filter(([id, a]) => CARDS[id]?.type === 'tid' && a.ok)
  const cards = right.sort((a, b) => a[1].ts - b[1].ts).slice(-6).map(([id]) => ({ year: CARDS[id].year, text: CARDS[id].text }))
  return [{ year: 1950, text: 'Mitten av 1900-talet' }, ...cards].sort((a, b) => a.year - b.year)
}

export function fits (tl, slot, year) {
  return (slot === 0 || tl[slot - 1].year <= year) && (slot >= tl.length || year <= tl[slot].year)
}

export const nearOk = (answer, guess) => Math.abs(guess - answer) <= answer * 0.2

/** Vad de andra bilarna svarade på samma kort. */
export function othersOn (s, card, car) {
  return Object.keys(s.cars).filter((c) => c !== car && s.ans[c]?.[card] && !s.ans[c][card].skip).map((c) => ({ ...s.cars[c], ...s.ans[c][card] }))
}

// ---------- Mål ----------

export function goals (s, st) {
  let cards = 0
  let right = 0
  let social = 0
  const cars = new Set()
  for (const [car, list] of Object.entries(s.ans)) {
    for (const [id, a] of Object.entries(list)) {
      if (a.s !== st || a.skip) continue
      cards += 1
      cars.add(car)
      if (a.ok) right += 1
      if (/^(vem|lie|pepp):/.test(id)) social += 1
    }
  }
  const tiles = Object.values(s.tiles[st] ?? {}).filter((t) => t.length).length
  const poets = new Set(s.lines.filter((l) => l.s === st).map((l) => l.car)).size
  const g = (id, icon, name, have, need, extra = true) => ({ id, icon, name, have: Math.min(have, need), need, done: have >= need && extra })
  return [
    g('spel', '🔁', 'Spela 20 kort, från minst två bilar', cards, 20, cars.size >= 2),
    g('ratt', '🎯', 'Klara 10 kort tillsammans', right, 10),
    g('kompis', '💛', 'Gör 4 kort om varandra', social, 4),
    g('rad', '🎤', 'Rader till ramsan från två bilar', poets, 2),
    g('spana5', '👀', 'Hitta 5 spaningsrutor', tiles, 5),
    g('spana9', '🔭', 'Hitta alla 9 rutor', tiles, 9)
  ]
}

export function result (s, st) {
  const us = goals(s, st).filter((g) => g.done).length
  return { us, them: 3, won: us > 3 }
}

export function totals (s) {
  return LEGS.reduce((t, l) => {
    const r = result(s, l.i)
    return { goals: t.goals + r.us, wins: t.wins + (r.won ? 1 : 0) }
  }, { goals: 0, wins: 0 })
}

// ---------- Ramsan ----------

export function verses (s, st) {
  return s.lines.filter((l) => isHome(l.s) === isHome(st)).map((l, i) => [l, i]).sort((a, b) => a[0].s - b[0].s || a[1] - b[1]).map((x) => x[0])
}

export function lastWord (s, st) {
  const l = verses(s, st).at(-1)
  return l ? (l.x.match(/[\p{L}\p{N}]+/gu) ?? ['']).at(-1) : ''
}

/** Ramsan för den här riktningen läses upp först när bilen är framme. */
export const revealed = (st, now) => now >= (isHome(st) ? END : CUP)
