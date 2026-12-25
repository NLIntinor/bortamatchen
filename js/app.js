// Bortamatchen – gränssnittet. Allt som händer blir händelser i loggen;
// skärmen ritas om ur läget som engine.js räknar fram.
import qrcode from 'qrcode-generator'
import * as E from './engine.js'
import { STAGES, CUP, END } from './data/stages.js'
import { TILES } from './data/index.js'
import { LEGS } from './plan.js'
import { Room } from './net.js'
import { Log, Sync, HELLO_MS } from './sync.js'
import { newRoom, parseLink, makeLink, openKey, seal, unseal, randomId } from './crypt.js'
import { esc, fmt, slotLabels, syncText, parseNumber, freeEmoji, badge, restartWord } from './uilogic.js'

const CAR_EMOJI = ['🫎', '🦊', '🐻', '🦉', '🐺', '🦔', '🐝', '🦖', '🦄', '🐙', '🚀', '⚡']
const KINDS = {
  quiz: ['⚡', 'Quiz', 'Läs högt. Alla i bilen får vara med och svara.'],
  rebus: ['🧩', 'Rebus', 'Vad föreställer figurerna? Håll upp eller beskriv dem.'],
  near: ['📏', 'Närmast', 'Enas om ett tal. Inom 20 procent räknas som klarat.'],
  tid: ['⏳', 'Tidslinjen', 'När hände det? Lägg kortet på rätt plats.'],
  hellre: ['⚖️', 'Hellre', 'Alla väljer och försvarar sitt val. Svara det som flest tycker.'],
  snack: ['💬', 'Snacka', 'Alla som vill får svara. Ingen behöver ha rätt.'],
  uppdrag: ['🎬', 'Uppdrag', 'Gör det tillsammans. Föraren är bara med om det går säkert.'],
  tre: ['⏱️', 'Tre på tio', 'Utse en person som säger tre på tio sekunder.'],
  ord: ['🤐', 'Förbjudna ord', 'Förklara ordet utan de förbjudna orden. Visa inte skärmen.'],
  myst: ['🕵️', 'Mysteriet', 'Läsaren tittar på lösningen. De andra ställer ja- och nejfrågor.'],
  story: ['📖', 'Berättelsen', 'Berätta vidare en mening var. De tre orden måste med.'],
  minns: ['📸', 'Minns du?', 'Prata om cupen. Alla som vill får svara.'],
  vem: ['🧑‍🤝‍🧑', 'Vem i laget?', 'Någon i en annan bil har skrivit det här. Vem?'],
  lie: ['🤥', 'Hitta lögnen', 'Två är sanna och en är påhittad. Vilken är lögnen?'],
  pepp: ['💛', 'Pepp', 'Skriv något bra om personen. Det visas för alla när ni är hemma.']
}
const TIMER = { tre: 10, ord: 45 }

// ---------- Lagring ----------

const store = {
  get (k) {
    try {
      return JSON.parse(localStorage.getItem(k))
    } catch {
      return null
    }
  },
  set (k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v))
      return true
    } catch {
      return false
    }
  }
}
const evKey = () => 'bm.ev.' + S.room.room
const seenKey = () => 'bm.seen.' + S.room.room

const $app = document.getElementById('app')
const $top = document.getElementById('top')
const $tabs = document.getElementById('tabs')

const S = { room: null, car: null, tab: 'spela', log: null, sync: null, net: null, state: null, card: null, reveal: null, type: null, clock: null, showSync: false, note: '', carEmoji: null, editing: null, keep: true, word: '', busy: false, storageFull: false }

function saveLog () {
  // En annan flik kan ha hunnit skriva: slå ihop i stället för att skriva över.
  S.log.merge(store.get(evKey()) ?? [])
  S.storageFull = !store.set(evKey(), S.log.all())
}
let saveTimer = null
function saveSoon () {
  saveTimer ??= setTimeout(() => {
    saveTimer = null
    saveLog()
  }, 500)
}

function add (data) {
  S.log.merge(store.get(evKey()) ?? [])
  const e = S.sync.add(data)
  saveLog()
  refresh()
  return e
}

function saveSession () {
  store.set('bm.session', { ...S.room, car: S.car })
}

// ---------- Anslutning ----------

async function enter (room, car = null) {
  if (!globalThis.crypto?.subtle) {
    S.note = 'Webbläsaren saknar kryptering. Öppna länken i Safari eller Chrome.'
    return render()
  }
  S.net?.pause()
  Object.assign(S, { room, car, state: null, card: null, reveal: null, type: null, clock: null, editing: null, word: '', note: '' })
  history.replaceState(null, '', makeLink(location.href, room))
  saveSession()
  // Mobilen måste ha samma id mellan omladdningar för att numreringen ska hålla.
  const devKey = 'bm.dev.' + room.room
  // Saknas loggen börjar vi om med nytt id, annars krockar numren med gamla.
  const dev = (store.get(evKey()) && store.get(devKey)) || randomId(6)
  store.set(devKey, dev)
  S.log = new Log(dev, store.get(evKey()) ?? [])
  const key = await openKey(room.key)
  let net = null
  S.sync = new Sync({
    log: S.log,
    timers: { now: () => Date.now(), later: (f, ms) => setTimeout(f, ms) },
    send: (m) => {
      if (!net?.connected) return false
      seal(key, m).then((box) => net.send(box))
      return true
    },
    onNew: () => {
      saveSoon()
      refresh()
    }
  })
  const sync = S.sync
  net = new Room({
    topic: 'bortamatchen/v1/' + room.room,
    onMessage: async (box) => {
      const m = await unseal(key, box)
      if (m && S.sync === sync) sync.receive(m)
    },
    onStatus: (up) => {
      if (up) sync.hello()
      render()
    }
  })
  S.net = net
  navigator.storage?.persist?.().catch(() => {})
  refresh()
}

setInterval(() => {
  if (S.net?.connected) S.sync.hello()
  if (S.room) render()
}, HELLO_MS)

document.addEventListener('visibilitychange', () => {
  if (!S.net) return
  if (document.visibilityState === 'visible') {
    S.net.resume()
    S.net.probe()
  } else {
    saveLog()
    S.net.pause()
  }
  wake()
})

let lock = null
/** Skärmen hålls tänd medan man spelar under en etapp. */
async function wake () {
  const want = document.visibilityState === 'visible' && !!S.car && S.tab === 'spela' && STAGES[here()].kind === 'leg'
  try {
    if (want && !lock) {
      lock = 'väntar'
      lock = (await navigator.wakeLock?.request('screen')) ?? null
      lock?.addEventListener('release', () => { lock = null })
    } else if (!want && lock?.release) await lock.release()
  } catch {
    lock = null
  }
}

// ---------- Läge ----------

let queued = false
/** Räknar om läget och ritar, högst en gång per bildruta. */
function refresh () {
  S.state = E.derive(S.log.all())
  if (queued) return
  queued = true
  setTimeout(() => {
    queued = false
    render()
  }, 0)
}

const here = () => (S.state && S.car ? E.stageOf(S.state, S.car) : 0)
const seenSet = () => new Set(store.get(seenKey()) ?? [])

function currentCard () {
  const done = S.state.ans[S.car] ?? {}
  if (S.card && !done[S.card.id]) return S.card
  S.clock = null
  S.card = E.nextCard(S.state, S.car, here(), { type: S.type, seen: seenSet() })
  return S.card
}

function finish (card, { v = null, ok = false, skip = false }) {
  const tl = card.type === 'tid' ? E.timeline(S.state, S.car) : null
  const before = E.goals(S.state, here()).filter((g) => g.done).map((g) => g.id)
  store.set(seenKey(), [...seenSet(), card.id])
  add({ t: 'ans', car: S.car, card: card.id, s: here(), v, ok, ...(skip ? { skip: true } : {}) })
  const scored = E.goals(S.state, here()).filter((g) => g.done && !before.includes(g.id))
  S.reveal = skip || (['snack', 'uppdrag', 'story', 'minns', 'pepp', 'tre', 'ord'].includes(card.type) && !scored.length) ? null : { card, v, ok, tl, scored }
  S.card = null
  S.clock = null
  render(true)
}

// ---------- Ritning ----------

/** Byter innehåll men behåller det som skrivs, fokus och öppna fällor. */
function put (el, html) {
  if (el._html === html) return
  const keep = {}
  for (const f of el.querySelectorAll('input[id],textarea[id]')) keep[f.id] = f.value
  const open = new Set([...el.querySelectorAll('details[id][open]')].map((d) => d.id))
  const act = document.activeElement
  const focus = act?.id && el.contains(act) ? [act.id, act.selectionStart, act.selectionEnd] : null
  el._html = html
  el.innerHTML = html
  for (const [id, v] of Object.entries(keep)) {
    const f = document.getElementById(id)
    if (f) f.value = v
  }
  for (const d of el.querySelectorAll('details[id]')) if (open.has(d.id)) d.open = true
  if (focus) {
    const f = document.getElementById(focus[0])
    f?.focus({ preventScroll: true })
    try {
      if (focus[1] !== null) f?.setSelectionRange?.(focus[1], focus[2])
    } catch {
      // Alla fält har inte markör.
    }
  }
}

function render (top = false) {
  if (S.room && !S.state) return
  const inside = !!(S.room && S.car && S.state)
  $top.hidden = !inside
  $tabs.hidden = !inside
  if (inside) {
    put($top, topHtml())
    put($tabs, [['spela', '🏑', 'Spela'], ['spana', '👀', 'Spana'], ['laget', '🧡', 'Laget'], ['resan', '🗺️', 'Resan']]
      .map(([id, icon, name]) => `<button data-act="tab" data-v="${id}" ${S.tab === id ? 'aria-current="page"' : ''}><span>${icon}</span>${name}</button>`).join(''))
  }
  const page = !S.room ? homeHtml : !S.car ? carHtml : { spela: playHtml, spana: tilesHtml, laget: teamHtml, resan: tripHtml }[S.tab]
  put($app, page())
  if (top) window.scrollTo(0, 0)
  wake()
}

const carName = (c) => {
  const x = S.state.cars[c]
  return x ? `${esc(x.emoji)} ${esc(x.name)}` : 'En bil'
}
const btn = (act, label, cls = '', v = '') => `<button class="btn ${cls}" data-act="${act}" data-v="${esc(v)}">${label}</button>`
const note = () => (S.note ? `<p class="accent" role="status">${esc(S.note)}</p>` : '')

function topHtml () {
  const st = STAGES[here()]
  const up = !!S.net?.connected
  const w = S.sync.waiting()
  return `<span aria-hidden="true">${st.icon}</span><span class="ttl">${esc(st.title)}</span><span class="sum">${E.totals(S.state).goals} mål</span>
    <button data-act="sync" aria-label="${esc(syncText({ up, waiting: w }))}"><span class="dot ${up ? '' : 'off'}"></span> ${badge({ up, waiting: w })}</button>`
}

/** Någon har startat en ny resa. Var och en väljer själv att följa med. */
function movedHtml () {
  const m = S.state.moved
  if (!m || m.room === S.room.room) return ''
  return `<div class="card play"><h2>Det finns en ny resa</h2><p>Någon i laget har startat om spelet. Kolla med de andra innan ni byter.</p>
    ${btn('follow', 'Följ med till nya resan', 'go')}${btn('hide', 'Det var ett misstag, ta bort', 'ghost slim', m.id)}</div>`
}

function restartHtml () {
  const prev = store.get('bm.prev.' + S.room.room)
  const chip = (v, label) => `<button class="opt ${S.keep === v ? 'right' : ''}" data-act="keep" data-v="${v ? 1 : 0}" aria-pressed="${S.keep === v}">${label}</button>`
  return `<details id="d-restart" class="card"><summary>Starta om spelet</summary><div class="list">
    <p>Skapar en ny resa från början: inga mål, svar, rader eller cupminnen. Den gamla resan finns kvar och går att gå tillbaka till.</p>
    <div class="opts">${chip(true, 'Behåll bilar och personer')}${chip(false, 'Börja helt tomt')}</div>
    <div><label for="word">Skriv <span class="accent">starta om</span> för att låsa upp knappen</label><input id="word" autocomplete="off" autocapitalize="none" maxlength="20"></div>
    <button class="btn" data-act="restart" ${restartWord(S.word) && !S.busy ? '' : 'disabled'}>${S.busy ? 'Startar ny resa …' : 'Starta en ny resa'}</button>
    ${prev ? btn('goback', 'Gå tillbaka till förra resan', 'ghost slim') : ''}</div></details>`
}

function syncHtml () {
  return movedHtml() + contactHtml()
}

function contactHtml () {
  if (!S.showSync) return ''
  const rows = S.net.diag().map((d) => `<li>${esc(d.server)}: ${d.up ? 'uppe' : esc(d.lastError || d.stage)}</li>`).join('')
  const ago = S.sync.lastHeard ? `Hörde en annan mobil för ${Math.round((Date.now() - S.sync.lastHeard) / 1000)} s sedan.` : 'Har inte hört någon annan mobil sedan sidan öppnades.'
  return `<div class="card"><h2>Kontakt</h2><p>${esc(syncText({ up: S.net.connected, waiting: S.sync.waiting() }))}</p>
    <p class="muted small">${ago} En mobil i en annan bil måste ha spelet öppet samtidigt för att ni ska få varandras nyheter.</p>
    ${S.storageFull ? '<p class="accent">Mobilen kan inte spara. Stäng inte sidan, och kolla att ni inte är i privat läge.</p>' : ''}
    <details id="d-srv"><summary>Detaljer</summary><ul class="small muted">${rows}</ul><p class="small muted">${esc(document.getElementById('foot').textContent)}</p></details>
    ${btn('sync', 'Stäng', 'ghost slim')}</div>`
}

const SAFETY = '<p class="small muted">Föraren kör, en passagerare håller i mobilen och läser högt.</p>'

function homeHtml () {
  return `<div class="huge">🏑</div><h1>Bortamatchen</h1>
    <p class="center muted">Bilspelet där hela laget spelar ihop, från Umeå till Uppsala och hem igen.</p>${note()}
    <div class="card"><h2>Har ni fått en länk?</h2><p>Öppna länken från lagets chatt, eller klistra in den här.</p>
      <label for="link">Inbjudningslänk</label><input id="link" autocomplete="off" placeholder="https://…">${btn('paste', 'Gå med', 'go')}</div>
    <div class="card"><h2>Först i laget?</h2><p>En person skapar resan och delar länken med alla bilar.</p>${btn('create', 'Skapa lagets resa')}</div>${SAFETY}`
}

const carEmoji = () => S.carEmoji ?? freeEmoji(CAR_EMOJI, Object.values(S.state?.cars ?? {}).map((c) => c.emoji))

function carHtml () {
  const cars = Object.values(S.state?.cars ?? {})
  const picked = carEmoji()
  return `<h1>Vilken bil åker du i?</h1>${note()}
    ${S.net && !S.net.connected ? '<p class="muted center">Söker kontakt med de andra …</p>' : ''}
    ${cars.length ? `<div class="card"><h2>Välj bil</h2>${cars.map((c) => btn('car', `${esc(c.emoji)} ${esc(c.name)}`, 'ghost', c.car)).join('')}</div>` : ''}
    <div class="card"><h2>${cars.length ? 'Eller lägg till er bil' : 'Lägg till er bil'}</h2>
      <p class="small muted">${cars.length ? '' : 'Vänta några sekunder först om du tror att någon redan har lagt till bilen. '}En gång per bil räcker.</p>
      <div><label for="carname">Bilens lagnamn</label><input id="carname" maxlength="20" autocomplete="off" placeholder="T.ex. Baksätesligan"></div>
      <div class="emojis" role="group" aria-label="Figur">${CAR_EMOJI.map((e) => `<button data-act="emoji" data-v="${e}" aria-pressed="${e === picked}">${e}</button>`).join('')}</div>
      ${btn('newcar', 'Lägg till bilen', 'go')}</div>${SAFETY}`
}

function goalsHtml (st) {
  return `<div class="list">${E.goals(S.state, st).map((g) => `<div class="goal ${g.done ? 'done' : ''}"><span>${g.done ? '✅' : g.icon}</span><span>${g.name}</span><span>${g.have}/${g.need}</span></div>`).join('')}</div>`
}

function matchHtml (st) {
  const s = STAGES[st]
  const r = E.result(S.state, st)
  return `<div class="card"><div class="score"><div>Laget<div class="n">${r.us}</div></div><div>–</div><div>${esc(s.opponent)}<div class="n">${r.them}</div></div></div>
    <details id="d-goal"><summary>Så gör vi mål på ${esc(s.opponent)}</summary>${goalsHtml(st)}<p class="small muted">Alla bilar hjälps åt. Fyra mål vinner etappen.</p></details>
    <p><b>Etappens regel:</b> ${esc(s.twist)}</p></div>`
}

function playHtml () {
  const st = here()
  const s = STAGES[st]
  if (s.kind === 'pre') return syncHtml() + preHtml()
  if (s.kind === 'end') return syncHtml() + endHtml()
  if (s.kind === 'cup') return `${syncHtml()}${cupHtml()}<h2>Spela vidare medan ni väntar</h2>${cardArea()}`
  const next = STAGES[st + 1]
  return `${syncHtml()}${cardArea()}${lineHtml(st)}${matchHtml(st)}
    ${btn('stage', next.kind === 'leg' ? `Vi har passerat ${esc(s.to)}` : `Vi är framme i ${esc(s.to)}!`, 'ghost', st + 1)}`
}

function cardArea () {
  const c = S.reveal ? null : currentCard()
  const types = E.openTypes(here())
  const picker = `<details id="d-type"><summary>${S.type ? `Bara ${KINDS[S.type][1].toLowerCase()} just nu` : 'Välj sort själv'}</summary><div class="words">
    ${['', ...types].map((t) => `<button class="chip" data-act="type" data-v="${t}" aria-pressed="${(S.type ?? '') === t}">${t ? `${KINDS[t][0]} ${KINDS[t][1]}` : '🎲 Blandat'}</button>`).join('')}</div></details>`
  if (S.reveal) return revealHtml(S.reveal) + picker
  if (!c) return `<div class="card play"><h2>${S.type ? 'Slut på den sorten just nu' : 'Ni har spelat alla kort hittills!'}</h2><p>${S.type ? 'Välj en annan sort, eller blandat.' : 'Fler kort kommer på nästa etapp. Spana, eller ta en paus från skärmen.'}</p></div>${picker}`
  return cardHtml(c) + picker
}

function cardHtml (c) {
  const [icon, name, hint] = KINDS[c.type]
  const opts = (list, cls = '') => `<div class="opts">${list.map((o, i) => `<button class="opt ${cls}" data-act="pick" data-v="${i}">${esc(o)}</button>`).join('')}</div>`
  const yesNo = (yes, no) => `<div class="two">${btn('done', yes, 'go', 1)}${btn('done', no, 'ghost', 0)}</div>`
  let body = ''
  if (c.type === 'quiz' || c.type === 'vem') body = `<p class="q">${c.type === 'vem' ? `”${esc(c.text)}”` : esc(c.text)}</p>${opts(c.options)}`
  else if (c.type === 'rebus') body = `<p class="q emoji">${esc(c.text)}</p>${opts(c.options)}`
  else if (c.type === 'hellre') body = `<p class="q">Skulle ni hellre …</p>${opts(c.options)}`
  else if (c.type === 'lie') body = `<p class="q">${esc(c.who)} i ${carName(c.car)} påstår:</p>${opts(c.options)}`
  else if (c.type === 'near') body = `<p class="q">${esc(c.text)}</p><label for="near">Ert svar${c.unit ? ` (${esc(c.unit)})` : ''}</label><input id="near" inputmode="numeric" autocomplete="off">${btn('near', 'Svara', 'go')}`
  else if (c.type === 'tid') {
    const tl = E.timeline(S.state, S.car)
    const lab = slotLabels(tl)
    const slot = (i) => `<button class="opt slot" data-act="pick" data-v="${i}">${lab[i]}</button>`
    body = `<p class="q">${esc(c.text)}</p><div class="opts">${slot(0)}${tl.map((x, i) => `<div class="tl"><b>${x.year}</b>${esc(x.text)}</div>${slot(i + 1)}`).join('')}</div>`
  } else if (c.type === 'ord' || c.type === 'tre') {
    const on = S.clock
    const t = c.type === 'ord' ? `<p class="q">${esc(c.text)}</p><p>Säg inte:</p><div class="words ban">${c.ban.map((b) => `<b>${esc(b)}</b>`).join('')}</div>` : `<p class="q">Säg tre ${esc(c.text)}!</p>`
    body = on || c.type === 'ord' ? t : '<p class="q">Vem vågar? Utse någon och tryck start.</p>'
    body += on ? `<div class="clock" id="clock" role="timer"></div>${yesNo('Klarade det', 'Inte den här gången')}` : btn('clock', `Starta ${TIMER[c.type]} sekunder`, 'go')
  } else if (c.type === 'myst') body = `<p class="q">${esc(c.text)}</p><details id="d-${esc(c.id)}"><summary>Lösningen, bara för läsaren</summary><p>${esc(c.answer)}</p></details>${yesNo('Vi löste det', 'Vi gav upp')}`
  else if (c.type === 'story') body = `<p class="q">${esc(c.text)}</p><p>De här orden måste med:</p><div class="words">${c.words.map((w) => `<b>${esc(w)}</b>`).join('')}</div>${btn('done', 'Slutet gott', 'go', 1)}`
  else if (c.type === 'pepp') body = `<p class="q">Vad är bra med ${esc(c.name)}?</p><label for="pepp">Hälsning från er bil</label><textarea id="pepp" maxlength="300"></textarea>${btn('pepp', 'Skicka pepp', 'go')}`
  else body = `<p class="q">${esc(c.text)}</p>${btn('done', c.type === 'uppdrag' ? 'Uppdraget klart' : 'Klart, nästa', 'go', 1)}`
  return `<div class="card play"><div class="kind"><span>${icon} ${name}</span></div>${body}<p class="small muted">${hint}</p>${note()}<div class="center"><button class="link" data-act="skip">Hoppa över</button></div></div>`
}

function revealHtml ({ card: c, v, ok, tl, scored }) {
  const others = E.othersOn(S.state, c.id, S.car)
  let body = ''
  if (c.options && c.type !== 'hellre') {
    body = `<p class="q ${c.type === 'rebus' ? 'emoji' : ''}">${c.type === 'lie' ? 'Lögnen var:' : esc(c.text)}</p><div class="opts">${c.options.map((o, i) => `<div class="opt ${i === c.correct ? 'right' : i === v ? 'wrong' : 'dim'}">${i === c.correct ? '✔ ' : i === v ? '✘ ' : ''}${esc(o)}</div>`).join('')}</div>`
  } else if (c.type === 'hellre') body = `<p class="q">Er bil vill hellre ${esc(c.options[v])}.</p>`
  else if (c.type === 'near') body = `<p class="q">${esc(c.text)}</p><p class="q accent">${fmt(c.answer)} ${esc(c.unit)}</p><p>Ni gissade ${fmt(v)}. ${esc(c.note)}</p>`
  else if (c.type === 'tid') body = `<p class="q">${esc(c.text)}</p><p class="q accent">${c.year}</p>${ok ? '<p>Kortet är med i er tidslinje.</p>' : `<p>Ni la det: ${esc(slotLabels(tl)[v].toLowerCase())}.</p>`}`
  else if (c.type === 'myst') body = `<p>${esc(c.answer)}</p>`
  const verdict = ['hellre', 'snack', 'uppdrag', 'story', 'minns', 'pepp'].includes(c.type) ? '' : `<p class="verdict ${ok ? 'y' : 'n'}">${ok ? 'Klarat!' : 'Inte den här gången.'}</p>`
  const says = (o) => (c.type === 'hellre' ? esc(c.options[o.v] ?? '') : c.type === 'near' && Number.isFinite(o.v) ? fmt(o.v) : o.ok ? 'klarade det' : 'missade')
  return `<div class="card play"><div class="kind"><span>${KINDS[c.type][0]} ${KINDS[c.type][1]}</span></div>${verdict}${body}
    ${scored.map((g) => `<p class="verdict y">🥅 MÅL! ${esc(g.name)}</p>`).join('')}
    ${others.length ? `<div class="list">${others.map((o) => `<div class="item"><b>${esc(o.emoji)} ${esc(o.name)}</b>: ${says(o)}</div>`).join('')}</div>` : ''}
    ${btn('next', 'Nästa kort', 'go')}</div>`
}

function lineHtml (st) {
  const mine = S.state.lines.some((l) => l.s === st && l.car === S.car)
  if (mine) return '<div class="card"><h2>🎤 Lagramsan</h2><p>Er rad för etappen är med. Hela ramsan visas när ni är framme.</p></div>'
  const w = E.lastWord(S.state, st)
  return `<div class="card"><h2>🎤 Lagramsan</h2><p>${w ? `Raden före slutar på <b class="accent">”${esc(w)}”</b>. Rimma gärna!` : 'Ni får skriva första raden.'} En rad per bil och etapp.</p>
    <label for="line">Er rad</label><input id="line" maxlength="120" autocomplete="off">${btn('line', 'Lägg till raden', 'slim')}</div>`
}

const removable = (id, inner) => `<div class="item"><div class="row"><span>${inner}</span><button class="link" data-act="hide" data-v="${esc(id)}">Ta bort</button></div></div>`

function poemHtml (st) {
  const list = E.verses(S.state, st)
  return `<div class="card"><h2>🎤 ${st > CUP ? 'Segerramsan' : 'Lagets ramsa'}</h2>${list.length ? `<div class="poem">${list.map((l) => `<p><span>${esc(l.x)}</span><button class="link small" data-act="hide" data-v="${esc(l.id)}" aria-label="Ta bort raden">✕</button></p>`).join('')}</div><p class="small muted">Läs den högt, gärna i omklädningsrummet.</p>` : '<p>Inga rader har kommit fram än.</p>'}</div>`
}

function preHtml () {
  const mine = Object.values(S.state.people).filter((p) => p.car === S.car)
  return `<div class="card play"><h2>Innan ni åker</h2><p>1. Dela länken så att alla bilar är med.</p><p>2. Lägg till alla i bilen och skriv tre oväntade saker om var och en. De andra bilarna ska gissa vem det är.</p>
    <p><b>${mine.length}</b> i er bil, <b>${Object.keys(S.state.people).length}</b> i hela laget hittills.</p>
    <div class="two">${btn('share', 'Dela länken')}${btn('tab', 'Lägg till folk', 'go', 'laget')}</div>${note()}</div>
    <div class="card"><h2>Så funkar det</h2><ul><li>Resan är 14 matcher: sju etapper ned och sju hem. Laget möter en ny motståndare på varje.</li><li>Alla bilar gör mål tillsammans. Ni behöver inte ha täckning, allt skickas när den kommer tillbaka.</li><li>Kör i er egen takt. Inget försvinner om ni pausar.</li></ul>${SAFETY}</div>
    ${btn('stage', 'Nu rullar vi från Umeå!', '', 1)}`
}

function memHtml () {
  return `<div class="card"><h2>📔 Cupminnen</h2><p>Skriv ner det ni vill minnas: matcher, skratt, bragder.</p><label for="mem">Nytt minne</label><textarea id="mem" maxlength="300"></textarea>${btn('mem', 'Spara minnet', 'slim')}
    <div class="list">${S.state.mems.map((m) => removable(m.id, `${esc(m.x)} <span class="muted small">${carName(m.car)}</span>`)).join('')}</div></div>`
}

function cupHtml () {
  return `<div class="card"><h2>🏆 Framme i Uppsala!</h2><p>Lycka till i cupen. Samla minnen nu, så finns de med på hemresan.</p></div>${poemHtml(1)}${memHtml()}${btn('stage', 'Nu åker vi hem!', '', CUP + 1)}`
}

function endHtml () {
  const t = E.totals(S.state)
  const people = Object.values(S.state.people)
  return `<div class="card play center"><div class="huge">🏠</div><h2>Hemma! Laget gjorde ${t.goals} mål och vann ${t.wins} av ${LEGS.length} etapper.</h2><p>Tack alla förare. Håll sidan öppen en stund så att allas hälsningar hinner fram.</p></div>
    ${poemHtml(END)}
    <h2>💛 Pepp till alla</h2>${people.map((p) => {
      const l = S.state.pepps.filter((x) => x.pid === p.pid)
      return `<div class="card"><h2>${esc(p.name)}</h2><div class="list">${l.length ? l.map((x) => removable(x.id, `${esc(x.x)} <span class="muted small">${carName(x.car)}</span>`)).join('') : '<p class="muted">Ingen hälsning än. Skriv en!</p>'}</div>
        <label for="p-${esc(p.pid)}">Skriv till ${esc(p.name)}</label><input id="p-${esc(p.pid)}" maxlength="300" autocomplete="off">${btn('peppto', 'Skicka', 'slim ghost', p.pid)}</div>`
    }).join('')}${memHtml()}`
}

function tilesHtml () {
  const st = here()
  const l = LEGS.findIndex((x) => x.i === st)
  if (l < 0) return '<div class="card"><h2>Spaningen börjar när ni kör</h2><p>Varje etapp har en ny bricka med nio saker att hitta tillsammans.</p></div>'
  const found = S.state.tiles[st] ?? {}
  return `<h2>Spana på väg mot ${esc(STAGES[st].to)}</h2><p class="muted">Tryck när ni ser det. Hela laget delar på brickan. Föraren tittar på vägen.</p>
    <div class="grid" lang="sv">${TILES.slice(l * 9, l * 9 + 9).map((t, i) => {
      const cars = found[i] ?? []
      return `<button class="tile ${cars.length ? 'team' : ''} ${cars.includes(S.car) ? 'mine' : ''}" data-act="tile" data-v="${i}" aria-pressed="${cars.includes(S.car)}">${esc(t)}${cars.length ? `<small>${cars.map((c) => esc(S.state.cars[c]?.emoji ?? '🚗')).join('')}</small>` : ''}</button>`
    }).join('')}</div>`
}

function teamHtml () {
  const people = Object.values(S.state.people)
  const ed = S.editing ? S.state.people[S.editing] : null
  const hints = ['En talang få känner till', 'Något jag gillade som liten', 'Något pinsamt, konstigt eller modigt']
  return `${syncHtml()}<div class="card"><h2>${ed ? `Ändra ${esc(ed.name)}` : 'Lägg till någon i er bil'}</h2>
      <p class="small muted">Gäller även föräldrar. Använd smeknamn eller förnamn. Skriv bara sådant som alla får veta, och avslöja inte vem det är.</p>
      <div><label for="pname">Namn</label><input id="pname" maxlength="20" autocomplete="off"></div>
      ${hints.map((h, i) => `<div><label for="f${i}">${h}</label><input id="f${i}" maxlength="140" autocomplete="off"></div>`).join('')}
      ${btn('person', ed ? 'Spara' : 'Lägg till', 'go')}${ed ? btn('unedit', 'Avbryt', 'ghost slim') : ''}${note()}</div>
    ${Object.values(S.state.cars).map((c) => {
      const mine = c.car === S.car
      const l = people.filter((p) => p.car === c.car)
      return `<div class="card"><h2>${esc(c.emoji)} ${esc(c.name)}${mine ? ' (ni)' : ''}</h2><p class="small muted">${esc(STAGES[E.stageOf(S.state, c.car)].title)}</p>
        <div class="list">${l.map((p) => `<div class="item"><div class="row"><b>${esc(p.name)}</b><span>${mine ? `<button class="link" data-act="edit" data-v="${esc(p.pid)}">Ändra</button>` : `<button class="link" data-act="move" data-v="${esc(p.pid)}">Åker med oss nu</button>`}</span></div></div>`).join('') || '<p class="muted">Ingen tillagd än.</p>'}</div></div>`
    }).join('')}
    <div class="card"><h2>🤥 Utmana de andra bilarna</h2><p>Två sanningar och en lögn. Skicka så många ni vill.</p>
      <div><label for="lwho">Vem är det som påstår?</label><input id="lwho" maxlength="20" autocomplete="off"></div>
      <div><label for="l0">Sant</label><input id="l0" maxlength="140" autocomplete="off"></div><div><label for="l1">Också sant</label><input id="l1" maxlength="140" autocomplete="off"></div>
      <div><label for="l2">Lögnen</label><input id="l2" maxlength="140" autocomplete="off"></div>${btn('lie', 'Skicka utmaningen', 'slim')}</div>
    <div class="card"><h2>Bjud in fler</h2><p class="small muted">Dela bara länken i laget. Den som har den kan läsa allt.</p><div class="qr">${qr()}</div>${btn('share', 'Dela länken')}${btn('leavecar', 'Byt bil på den här mobilen', 'ghost slim')}</div>${restartHtml()}`
}

let qrCache = null
function qr () {
  if (qrCache?.room !== S.room.room) {
    const q = qrcode(0, 'M')
    q.addData(makeLink(location.href, S.room))
    q.make()
    qrCache = { room: S.room.room, svg: q.createSvgTag({ scalable: true, margin: 2 }) }
  }
  return qrCache.svg
}

function feedText (e) {
  const who = carName(e.car)
  if (e.t === 'car') return `${who} är med på resan`
  if (e.t === 'person') return `${esc(S.state.people[e.pid]?.name ?? '')} åker med`
  if (e.t === 'stage') return e.s === END ? `${who} är hemma` : e.s === CUP ? `${who} är framme i Uppsala` : STAGES[e.s].kind === 'leg' ? `${who} lämnar ${esc(STAGES[e.s].from)}` : `${who} laddar upp`
  if (e.t === 'tile') return `${who} hittade: ${esc(TILES[LEGS.findIndex((l) => l.i === e.s) * 9 + e.i] ?? '')}`
  if (e.t === 'line') return `${who} skrev en rad i ramsan`
  if (e.t === 'lie') return `${who} skickade en utmaning`
  return `${who} sparade ett cupminne`
}

function tripHtml () {
  const now = here()
  return `${syncHtml()}<div class="card"><h2>Senaste nytt</h2><div class="list">${S.state.feed.slice(0, 8).map((e) => `<div class="item small">${feedText(e)}</div>`).join('') || '<p class="muted">Inget än.</p>'}</div></div>
    ${E.revealed(1, now) && now !== CUP ? poemHtml(1) : ''}
    <h2>Matcherna</h2>${LEGS.map((l) => {
      const r = E.result(S.state, l.i)
      if (l.i > now) return `<div class="item muted">🔒 ${esc(l.title)}</div>`
      return `<div class="item"><div class="row"><b>${l.icon} ${esc(l.title)}</b><b class="${r.won ? 'accent' : ''}">${r.us}–${r.them}</b></div><p class="small muted">Mot ${esc(l.opponent)}. ${l.i < now ? esc(l.report) : 'Pågår.'}</p>
        ${l.i < now ? `<details id="d-m${l.i}"><summary class="small">Målen</summary>${goalsHtml(l.i)}</details>` : ''}</div>`
    }).join('')}
    ${now > 0 ? btn('stage', 'Gå tillbaka en etapp', 'ghost slim', now - 1) : ''}`
}

// ---------- Händelser ----------

const val = (id) => (document.getElementById(id)?.value ?? '').replace(/\s+/g, ' ').trim()
const clear = (...ids) => ids.forEach((id) => {
  const f = document.getElementById(id)
  if (f) f.value = ''
})
function say (msg) {
  S.note = msg
  render()
}

let audio = null
function beep () {
  try {
    const o = audio.createOscillator()
    const g = audio.createGain()
    g.gain.value = 0.2
    o.connect(g).connect(audio.destination)
    o.frequency.value = 660
    o.start()
    o.stop(audio.currentTime + 0.5)
  } catch {
    // Ljud är inte viktigt.
  }
  navigator.vibrate?.(300)
}

const actions = {
  create: () => enter(newRoom()),
  paste () {
    const r = parseLink(val('link'))
    if (r) enter(r)
    else say('Det där är inte en komplett inbjudningslänk. Kopiera hela länken från chatten.')
  },
  emoji (v) {
    S.carEmoji = v
    render()
  },
  newcar () {
    const name = val('carname')
    if (!name) return say('Ge bilen ett namn först.')
    const emoji = carEmoji()
    S.car = 'c' + randomId(6)
    S.note = ''
    add({ t: 'car', car: S.car, name, emoji })
    saveSession()
    render(true)
  },
  car (v) {
    S.car = v
    S.note = ''
    saveSession()
    render(true)
  },
  leavecar () {
    Object.assign(S, { car: null, card: null, reveal: null })
    saveSession()
    render(true)
  },
  tab (v) {
    S.tab = v
    S.note = ''
    render(true)
  },
  sync () {
    S.showSync = !S.showSync
    if (S.showSync && S.tab === 'spana') S.tab = 'spela'
    S.net.probe()
    render(true)
  },
  type (v) {
    Object.assign(S, { type: v || null, card: null, reveal: null, clock: null })
    render()
  },
  pick (v) {
    const c = S.card
    const i = Number(v)
    if (c.type === 'tid') finish(c, { v: i, ok: E.fits(E.timeline(S.state, S.car), i, c.year) })
    else finish(c, { v: i, ok: c.type !== 'hellre' && i === c.correct })
  },
  near () {
    const n = parseNumber(val('near'))
    if (n === null) return say('Skriv ett helt tal.')
    S.note = ''
    finish(S.card, { v: n, ok: E.nearOk(S.card.answer, n) })
  },
  done: (v) => finish(S.card, { ok: v === '1' && ['ord', 'tre', 'myst'].includes(S.card.type) }),
  skip () {
    S.note = ''
    finish(S.card, { skip: true })
  },
  next () {
    S.reveal = null
    render(true)
  },
  clock () {
    S.clock = { end: Date.now() + TIMER[S.card.type] * 1000 }
    render()
    tick()
  },
  pepp () {
    const x = val('pepp')
    if (!x) return say('Skriv något först.')
    const c = S.card
    S.note = ''
    add({ t: 'pepp', car: S.car, pid: c.pid, x })
    clear('pepp')
    finish(c, {})
  },
  peppto (pid) {
    const x = val('p-' + pid)
    if (!x) return
    clear('p-' + pid)
    add({ t: 'pepp', car: S.car, pid, x })
  },
  line () {
    const x = val('line')
    if (!x) return
    clear('line')
    add({ t: 'line', car: S.car, s: here(), x })
  },
  mem () {
    const x = val('mem')
    if (!x) return
    clear('mem')
    add({ t: 'mem', car: S.car, x })
  },
  hide (ref) {
    if (confirm('Ta bort för alla i laget?')) add({ t: 'hide', ref })
  },
  person () {
    const name = val('pname')
    if (!name) return say('Skriv ett namn först.')
    const facts = [0, 1, 2].map((i) => val('f' + i)).filter(Boolean)
    const pid = S.editing ?? 'p' + randomId(6)
    clear('pname', 'f0', 'f1', 'f2')
    S.editing = null
    S.note = `${name} är med!`
    add({ t: 'person', pid, name, car: S.car, facts })
  },
  edit (pid) {
    S.editing = pid
    S.note = ''
    render(true)
    const p = S.state.people[pid]
    document.getElementById('pname').value = p.name
    for (let i = 0; i < 3; i++) document.getElementById('f' + i).value = p.facts[i] ?? ''
  },
  unedit () {
    S.editing = null
    clear('pname', 'f0', 'f1', 'f2')
    render()
  },
  move (pid) {
    const p = S.state.people[pid]
    add({ t: 'person', pid, name: p.name, facts: p.facts, car: S.car })
  },
  lie () {
    const it = [val('l0'), val('l1'), val('l2')]
    if (it.some((x) => !x)) return say('Fyll i alla tre påståendena.')
    const at = Math.floor(Math.random() * 3)
    const items = [it[0], it[1]]
    items.splice(at, 0, it[2])
    const who = val('lwho')
    clear('lwho', 'l0', 'l1', 'l2')
    S.note = 'Utmaningen är på väg till de andra bilarna.'
    add({ t: 'lie', car: S.car, who, items, lie: at })
  },
  tile (v) {
    const i = Number(v)
    const on = !(S.state.tiles[here()]?.[i] ?? []).includes(S.car)
    add({ t: 'tile', car: S.car, s: here(), i, on })
  },
  stage (v) {
    const to = Number(v)
    const q = to < here() ? 'Gå tillbaka en etapp för hela bilen?' : to === 1 ? 'Är alla med och bältade?' : `Gå vidare till ${STAGES[to].title} för hela bilen?`
    if (!confirm(q)) return
    Object.assign(S, { card: null, reveal: null, type: null, tab: 'spela' })
    add({ t: 'stage', car: S.car, s: to })
    render(true)
  },
  keep (v) {
    S.keep = v === '1'
    render()
  },
  async restart () {
    if (S.busy || !restartWord(val('word'))) return
    if (!confirm(S.keep ? 'Starta en ny resa? Alla mål och svar börjar om från noll.' : 'Starta en helt tom resa, även utan bilar och personer?')) return
    S.busy = true
    const old = { ...S.room, car: S.car }
    const room = newRoom()
    const carry = E.carryOver(S.state, S.keep)
    const car = S.keep ? S.car : null
    add({ t: 'moved', ...room, keep: S.keep })
    // Ge beskedet en chans att nå de andra innan vi lämnar det gamla rummet.
    await new Promise((resolve) => setTimeout(resolve, 1500))
    store.set('bm.prev.' + room.room, old)
    clear('word')
    await enter(room, car)
    S.busy = false
    S.tab = 'spela'
    for (const e of carry) S.sync.add(e)
    saveLog()
    S.note = 'Ny resa! Dela den nya länken i lagets chatt så att alla kommer med.'
    refresh()
    window.scrollTo(0, 0)
  },
  async follow () {
    const m = S.state.moved
    if (!m || !confirm('Byta till den nya resan? Den gamla finns kvar.')) return
    const room = { room: m.room, key: m.key }
    if (!store.get('bm.prev.' + m.room)) store.set('bm.prev.' + m.room, { ...S.room, car: S.car })
    await enter(room, m.keep ? S.car : null)
    S.tab = 'spela'
    render(true)
  },
  async goback () {
    const p = store.get('bm.prev.' + S.room.room)
    if (!p || !confirm('Gå tillbaka till den förra resan?')) return
    await enter({ room: p.room, key: p.key }, p.car)
    S.tab = 'spela'
    render(true)
  },
  async share () {
    const url = makeLink(location.href, S.room)
    try {
      if (navigator.share) await navigator.share({ title: 'Bortamatchen', text: 'Häng med på Bortamatchen, lagets bilspel! Öppna länken i Safari eller Chrome innan ni åker.', url })
      else {
        await navigator.clipboard.writeText(url)
        say('Länken är kopierad. Klistra in den i lagets chatt.')
      }
    } catch (e) {
      if (e?.name !== 'AbortError') say('Det gick inte att dela. Kopiera adressen högst upp i webbläsaren.')
    }
  }
}

document.addEventListener('click', (ev) => {
  const el = ev.target.closest?.('[data-act]')
  if (!el || el.disabled) return
  audio ??= globalThis.AudioContext ? new AudioContext() : null
  actions[el.dataset.act]?.(el.dataset.v)
})

document.addEventListener('input', (ev) => {
  if (ev.target.id !== 'word') return
  S.word = ev.target.value
  render()
})

function tick () {
  const el = document.getElementById('clock')
  if (!S.clock || !el) return
  const left = Math.max(0, Math.ceil((S.clock.end - Date.now()) / 1000))
  el.textContent = left ? String(left) : 'Tiden är ute!'
  if (!left && !S.clock.rung) {
    S.clock.rung = true
    beep()
  }
}
setInterval(tick, 200)

window.addEventListener('pagehide', () => S.log && saveLog())
window.addEventListener('hashchange', () => {
  const r = parseLink(location.href)
  if (r && r.room !== S.room?.room) start()
})

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {})

function start () {
  const link = parseLink(location.href)
  const ses = store.get('bm.session')
  if (link) enter(link, ses?.room === link.room ? ses.car : null)
  else if (ses?.room && ses?.key) enter({ room: ses.room, key: ses.key }, ses.car)
  else render()
}
start()
