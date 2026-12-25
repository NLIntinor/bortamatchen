// Två bilar i riktig Chrome via de riktiga meddelandeservrarna. Bil B tappar
// täckningen, laddar om sidan offline, spelar vidare och kommer sedan ikapp.
//   npm run e2e        (BASE_URL=... provar en publicerad sida)
import { chromium } from 'playwright-core'
import { createServer } from 'node:http'
import { readFileSync, mkdirSync } from 'node:fs'

// Oberoende delar som kan köras samtidigt: 'natet', 'resan' och 'omstart'.
const part = process.argv[2]
if (!['natet', 'resan', 'omstart'].includes(part)) throw new Error('Ange natet, resan eller omstart')
const out = 'e2e/shots-' + part
mkdirSync(out, { recursive: true })
const server = createServer((req, res) => {
  const sw = req.url.startsWith('/sw.js')
  res.writeHead(200, { 'content-type': sw ? 'text/javascript' : 'text/html; charset=utf-8' })
  res.end(readFileSync(sw ? 'docs/sw.js' : 'docs/index.html'))
}).listen(0)
const base = process.env.BASE_URL ?? `http://localhost:${server.address().port}/`
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' })
const errors = []
const check = (ok, msg) => { console.log(ok ? 'ok  ' : 'FEL ', msg); if (!ok) errors.push(msg) }

async function phone (name, url) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 740 }, deviceScaleFactor: 2, locale: 'sv-SE' })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`))
  page.on('dialog', (d) => d.accept())
  await page.goto(url)
  return { ctx, page, name }
}
const shot = (p, n) => p.page.screenshot({ path: `${out}/${n}.png`, fullPage: true })
const act = (p, a, v) => p.page.click(`[data-act=${a}]${v === undefined ? '' : `[data-v="${v}"]`} >> nth=0`)
const tab = (p, v) => p.page.click(`#tabs [data-v=${v}]`)
const sees = (p, text, ms = 30000) => p.page.waitForFunction((t) => document.querySelector('#app').innerText.includes(t), text, { timeout: ms }).then(() => true, () => false)
const person = async (p, name, facts) => {
  await p.page.fill('#pname', name)
  for (const [i, f] of facts.entries()) await p.page.fill('#f' + i, f)
  await act(p, 'person')
}
const kinds = new Set()
async function play (p, n) {
  for (let i = 0; i < n; i++) {
    const k = (await p.page.textContent('.card.play .kind').catch(() => '')).trim()
    if (!k) { errors.push('Inget kort'); return }
    if (!kinds.has(k)) {
      kinds.add(k)
      await shot(p, 'kort-' + k.replace(/[^\p{L}]+/gu, '-'))
    }
    if (await p.page.$('[data-act=clock]')) await act(p, 'clock')
    if (await p.page.$('button.opt')) await p.page.click(`button.opt >> nth=${i % 2}`)
    else if (await p.page.$('#near')) { await p.page.fill('#near', '1 000'); await act(p, 'near') }
    else if (await p.page.$('#pepp')) { await p.page.fill('#pepp', 'Alltid schysst!'); await act(p, 'pepp') }
    else await act(p, 'done')
    if (await p.page.$('[data-act=next]')) {
      if (i < 3) await shot(p, 'facit-' + i)
      await act(p, 'next')
    }
  }
}

const a = await phone('A', base)
await shot(a, '01-start')
await act(a, 'create')
await a.page.fill('#carname', '<i>Älgarna</i>')
await shot(a, '02-bil')
await act(a, 'newcar')
await shot(a, '03-uppladdning')
const link = a.page.url()
check(/#r=/.test(link), 'länken innehåller rum och nyckel')

const b = await phone('B', link)
check(await sees(b, '<i>Älgarna</i>'), 'bil B ser bil A (och namnet är skyddat mot HTML)')
await b.page.fill('#carname', 'Rävarna')
await act(b, 'newcar')
for (const [p, names] of [[a, ['Ada', 'Bea']], [b, ['Cia', 'Disa', 'Eva', 'Fia']]]) {
  await tab(p, 'laget')
  for (const n of names) await person(p, n, [`Hemlis ett om någon ${n.length}${n.charCodeAt(0)}`, 'Kan jonglera ' + n.charCodeAt(0)])
}
await b.page.fill('#lwho', 'Cia'); await b.page.fill('#l0', 'Jag har en katt'); await b.page.fill('#l1', 'Jag gillar regn'); await b.page.fill('#l2', 'Jag har varit i rymden')
await act(b, 'lie')
check(await sees(a, 'Fia'), 'bil A ser folket i bil B')
await shot(a, '04-laget')
for (const p of [a, b]) { await tab(p, 'spela'); await act(p, 'stage', 1) }
check(await a.page.evaluate(() => { const e = JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('bm.ev.')))).filter((x) => x.t === 'car').map((x) => x.emoji); return e.length === 2 && e[0] !== e[1] }), 'bilarna får olika figurer')

if (part === 'natet') {await play(a, 9)
await a.page.fill('#line', 'Vi åker genom natten')
await act(a, 'line')
await shot(a, '05-etapp')

// Bil B kör in i en radioskugga och laddar om sidan.
await b.page.evaluate(() => navigator.serviceWorker.ready)
await b.page.waitForTimeout(1000)
await b.ctx.setOffline(true)
await b.page.reload().catch((e) => errors.push('Omladdning offline: ' + e.message))
check(await sees(b, 'Etappens regel', 8000), 'bil B kan ladda om sidan utan nät')
await play(b, 13)
await tab(b, 'spana')
for (let i = 0; i < 5; i++) await act(b, 'tile', i)
await shot(b, '06-spana')
await tab(b, 'spela')
await b.page.click('#top [data-act=sync]')
check(await sees(b, 'skickas senare', 5000), 'bil B ser att saker väntar')
await shot(b, '07-offline')
await b.ctx.setOffline(false)
await tab(a, 'spana')
check(await a.page.waitForFunction(() => document.querySelectorAll('.tile.team').length === 5, null, { timeout: 45000 }).then(() => true, () => false), 'bil A får bil B:s rutor när täckningen är tillbaka')
check(await b.page.waitForFunction(() => /slutar på/.test(document.querySelector('#app').innerText), null, { timeout: 45000 }).then(() => true, () => false), 'bil B får bil A:s rad')
await b.page.fill('#line', 'och hejar på varandra i matchen')
await act(b, 'line')
await tab(a, 'spela')
await a.page.click('#d-goal summary')
await shot(a, '08-mål')

} else if (part === 'omstart') {
await play(a, 4)
const old = a.page.url()
await tab(a, 'laget')
check(!(await a.page.isVisible('[data-act=restart]')), 'omstart är gömd tills man fäller ut den')
await a.page.click('#d-restart summary')
check(await a.page.isDisabled('[data-act=restart]'), 'knappen är låst från början')
await a.page.fill('#word', 'starta')
check(await a.page.isDisabled('[data-act=restart]'), 'halva ordet räcker inte')
await a.page.type('#word', ' om')
check(await a.page.isEnabled('[data-act=restart]'), 'rätt ord låser upp')
await shot(a, '01-omstart')
await act(a, 'restart')
check(await sees(a, 'Ny resa!'), 'ny resa startar')
check(a.page.url() !== old && (await a.page.innerText('#top')).includes('0 mål'), 'ny länk och noll mål')
check(await sees(a, '2 i er bil, 6 i hela laget'), 'bilar och personer följer med')
await shot(a, '02-ny-resa')
check(b.page.url() === old && await sees(b, 'Det finns en ny resa'), 'bil B är kvar men får frågan')
await shot(b, '03-erbjudande')
await act(b, 'follow')
check(await sees(b, '4 i er bil, 6 i hela laget'), 'bil B följer med i samma bil')
check(b.page.url() === a.page.url(), 'båda är i samma resa')
await tab(a, 'laget')
await a.page.click('#d-restart summary')
await act(a, 'goback')
check(await sees(a, 'Etappens regel') && a.page.url() === old, 'det går att gå tillbaka till den gamla resan')
await act(a, 'hide')
check(await a.page.waitForFunction(() => !document.querySelector('[data-act=follow]'), null, { timeout: 5000 }).then(() => true, () => false), 'ett misstag går att ta bort')
} else {
await b.page.fill('#line', 'och hejar på varandra i matchen')
await act(b, 'line')
await play(a, 6)
for (let s = 2; s <= 8; s++) { await act(a, 'stage', s); if (s < 8) await play(a, 6) }
check(await sees(a, 'och hejar på varandra i matchen'), 'hela ramsan visas i Uppsala')
await a.page.fill('#mem', 'Vi vann på straffar')
await act(a, 'mem')
await shot(a, '09-cup')
for (let s = 9; s <= 16; s++) { await act(a, 'stage', s); if (s < 16) await play(a, 9) }
check(await sees(a, 'Alltid schysst!'), 'peppen visas hemma')
await shot(a, '10-hemma')
await tab(a, 'resan')
await shot(a, '11-resan')
check(kinds.size === 15, `alla 15 sorter har spelats (${kinds.size}: ${[...kinds].join(', ')})`)
}
const wide = await a.page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
check(!wide, 'ingen sidledsrullning')
console.log(errors.length ? 'FEL:\n' + errors.join('\n') : 'Inga fel')
await browser.close()
server.close()
process.exit(errors.length ? 1 : 0)
