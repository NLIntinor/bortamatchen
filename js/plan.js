// Fördelar alla kort över etapperna i förväg. Samma ordning i alla mobiler,
// så att bilarnas svar går att jämföra. Nya sorter låses upp längs vägen.
import { BANKS } from './data/index.js'
import { STAGES } from './data/stages.js'

/** Försiktigt räknade minuter per kort, för att kunna testa att det räcker. */
export const MINUTES = { quiz: 0.75, rebus: 0.75, near: 1.5, tid: 1, hellre: 2, snack: 3, uppdrag: 3, tre: 0.5, minns: 3, ord: 1.5, myst: 5, story: 5 }

/** Första etappen (1–14) där sorten är med. */
export const UNLOCK = { quiz: 1, rebus: 1, near: 1, hellre: 1, snack: 1, uppdrag: 1, tre: 1, ord: 2, myst: 3, tid: 4, story: 5, minns: 8, vem: 1, lie: 1, pepp: 8 }

export function hash (str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619)
  h ^= h >>> 13
  h = Math.imul(h, 0x5bd1e995)
  return (h ^ (h >>> 15)) >>> 0
}

/** Stabil blandning: samma nyckel ger alltid samma ordning. */
export function shuffled (list, key) {
  return list.map((x, i) => [hash(key + ':' + i), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1])
}

function options (id, [right, ...wrong]) {
  const opts = shuffled([right, ...wrong], id)
  return { options: opts, correct: opts.indexOf(right) }
}

function makeCard (type, i) {
  const x = BANKS[type][i]
  const id = `${type}:${i}`
  if (type === 'quiz' || type === 'rebus') return { id, type, text: x[0], ...options(id, x.slice(1, 5)), at: x[5] }
  if (type === 'near') return { id, type, text: x[0], answer: x[1], unit: x[2], note: x[3] ?? '' }
  if (type === 'tid') return { id, type, text: x[0], year: x[1] }
  if (type === 'hellre') return { id, type, options: x }
  if (type === 'ord') return { id, type, text: x[0], ban: x.slice(1) }
  if (type === 'myst') return { id, type, text: x[0], answer: x[1] }
  if (type === 'story') return { id, type, text: x[0], words: x.slice(1) }
  return { id, type, text: x }
}

export const CARDS = {}
export const LEGS = STAGES.filter((s) => s.kind === 'leg')
export const PLAN = {}

const piles = LEGS.map(() => ({}))
for (const type of Object.keys(BANKS)) {
  const cards = BANKS[type].map((_, i) => makeCard(type, i))
  for (const c of cards) CARDS[c.id] = c
  const from = UNLOCK[type] - 1
  const size = LEGS.map((_, l) => (l < from ? 0 : Math.floor(((l - from + 1) * cards.length) / (LEGS.length - from)) - Math.floor(((l - from) * cards.length) / (LEGS.length - from))))
  const free = shuffled(cards.filter((c) => !c.at), type)
  const tied = (l) => cards.filter((c) => c.at === l + 1)
  size.forEach((n, l) => {
    piles[l][type] = tied(l)
  })
  // Det som är kvar går till etapperna som har minst, så allt används.
  while (free.length) {
    let best = from
    for (let l = from; l < LEGS.length; l++) if (piles[l][type].length - size[l] < piles[best][type].length - size[best]) best = l
    piles[best][type].push(free.pop())
  }
}
LEGS.forEach((leg, l) => {
  const pile = piles[l]
  const total = Object.fromEntries(Object.entries(pile).map(([t, c]) => [t, c.length]))
  const out = []
  let last = ''
  for (;;) {
    // Den sort som har störst andel kvar, men aldrig samma som nyss.
    const types = Object.keys(pile).filter((t) => pile[t].length)
    if (!types.length) break
    const pick = (types.length > 1 ? types.filter((t) => t !== last) : types).sort((a, b) => pile[b].length / total[b] - pile[a].length / total[a] || hash(leg.i + a) - hash(leg.i + b))[0]
    out.push(pile[pick].shift().id)
    last = pick
  }
  PLAN[leg.i] = out
})
