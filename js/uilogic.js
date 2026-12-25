// Små rena hjälpfunktioner till gränssnittet.
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c])
export const fmt = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')

export function slotLabels (tl) {
  const out = ['Före ' + tl[0].year]
  for (let i = 1; i < tl.length; i++) out.push(tl[i - 1].year === tl[i].year ? 'Samma år som ' + tl[i].year : `Mellan ${tl[i - 1].year} och ${tl[i].year}`)
  out.push('Efter ' + tl.at(-1).year)
  return out
}

export function syncText ({ up, waiting }) {
  const n = waiting === 1 ? '1 sak' : `${waiting} saker`
  if (!up) return waiting ? `Ingen täckning. Spela vidare, ${n} skickas senare.` : 'Ingen täckning. Spela vidare, allt sparas i mobilen.'
  return waiting ? `Uppkopplad. ${n} väntar på att en annan mobil ska svara.` : 'Uppkopplad och ikapp.'
}

export function parseNumber (raw) {
  const t = String(raw ?? '').replace(/\s/g, '')
  return /^\d{1,12}$/.test(t) ? Number(t) : null
}

export const freeEmoji = (all, taken) => all.find((e) => !taken.includes(e)) ?? all[0]
export const badge = ({ up, waiting }) => (!up && waiting ? String(waiting) : '')

/** Omstart ska inte gå att göra av misstag: orden måste skrivas ut. */
export const restartWord = (raw) => String(raw ?? '').trim().replace(/\s+/g, ' ').toLowerCase() === 'starta om'
