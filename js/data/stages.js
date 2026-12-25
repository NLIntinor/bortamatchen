// Resan: uppladdning, sju etapper ned, cupen, sju etapper hem, hemma.
// Varje etapp är en match mot en ny motståndare, med en egen regel i bilen.

const DOWN = [
  ['Umeå', 'Örnsköldsvik', '🫎', 'Älgarna IF', 'Den som säger "är vi framme snart?" måste sjunga en rad ur valfri låt.', 'Älgarna stod mest stilla på vägen och tittade.'],
  ['Örnsköldsvik', 'Härnösand', '🌫️', 'Dimman BK', 'Alla i bilen har ett nytt förnamn ända till Härnösand. Bestäm åt personen till höger.', 'Ingen såg vad som hände, men mål blev det.'],
  ['Härnösand', 'Sundsvall', '🐉', 'Stendrakarna', 'Varje gång bilen passerar en trafikplats ska alla utom föraren göra vågen.', 'Drakarna sprutade eld men träffade ribban.'],
  ['Sundsvall', 'Hudiksvall', '🥱', 'Gäsparna FC', 'Den som gäspar ger alla i bilen en komplimang.', 'Gäspningen smittade av sig på båda bänkarna.'],
  ['Hudiksvall', 'Söderhamn', '🌲', 'Granskogens SK', 'Ingen får säga ordet "jag". Säg "kaptenen" i stället.', 'Bakom varje gran stod en gran till.'],
  ['Söderhamn', 'Gävle', '🚽', 'Kissnödig United', 'Alla svar på frågor i spelet ska ges med kommentatorsröst.', 'Matchen avbröts för en välbehövlig paus.'],
  ['Gävle', 'Uppsala', '🐐', 'Halmbockarna', 'Viskzon: alla repliker i spelet viskas, men målen ska jublas fram.', 'Bocken var het i början men brann ut.']
]
const HOME = [
  ['Uppsala', 'Gävle', '🧦', 'Blöta Strumpor IK', 'Varje person berättar vad den luktar bäst efter cupen: seger, saft eller strumpor.', 'De lämnade spår efter sig på hela planen.'],
  ['Gävle', 'Söderhamn', '🦉', 'Nattugglorna', 'Svara på varje fråga med ett uggleljud först.', 'Ugglorna vaknade lagom till slutsignalen.'],
  ['Söderhamn', 'Hudiksvall', '🍬', 'Sockerchocken', 'Den som skrattar högst får bestämma nästa låt.', 'Rasande start, sedan somnade de på bänken.'],
  ['Hudiksvall', 'Sundsvall', '❄️', 'Snöröken HC', 'Alla pratar i tredje person om sig själva.', 'Det yrde rejält framför mål.'],
  ['Sundsvall', 'Härnösand', '🎧', 'Tappade Hörsnäckan', 'Säg "assist!" varje gång någon i bilen hjälper någon annan. Räkna tillsammans.', 'De hörde aldrig slutsignalen.'],
  ['Härnösand', 'Örnsköldsvik', '🌉', 'Brotrollen', 'Håll andan över varje bro. Gäller inte Högakustenbron, och inte föraren!', 'Trollen krävde tull men fick stryk.'],
  ['Örnsköldsvik', 'Umeå', '🛏️', 'Egna Sängen IF', 'Avsluta varje kort med att tacka någon för något från resan.', 'En lockande motståndare, men laget höll sig vaket.']
]

const leg = (home) => ([from, to, icon, opponent, twist, report]) => ({ kind: 'leg', home, from, to, icon, opponent, twist, report })

export const STAGES = [
  { kind: 'pre', icon: '🎒', title: 'Uppladdning' },
  ...DOWN.map(leg(false)),
  { kind: 'cup', icon: '🏆', title: 'Storvretacupen' },
  ...HOME.map(leg(true)),
  { kind: 'end', icon: '🏠', title: 'Hemma igen' }
].map((s, i) => ({ ...s, i, title: s.title ?? `${s.from} – ${s.to}` }))

export const CUP = STAGES.findIndex((s) => s.kind === 'cup')
export const END = STAGES.length - 1
