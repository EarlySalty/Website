import { FAKTEN, GRENZEN, HELDEN, STIL, UEBUNG_WEITER, VERSIONEN, VOR_DEM_FENSTER } from './data.js'

const nf = (stellen) => new Intl.NumberFormat('de-DE', { minimumFractionDigits: stellen, maximumFractionDigits: stellen })
const f0 = nf(0)
const f1 = nf(1)
const f2 = nf(2)

export const n0 = (n) => f0.format(n)
export const d1 = (n) => f1.format(n).replace('-', '−')
export const d2 = (n) => f2.format(n).replace('-', '−')
export const s1 = (n) => {
  const text = f1.format(Math.abs(n))
  if (text === '0,0') return text
  return n < 0 ? `−${text}` : `+${text}`
}

const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
export const versionKurz = (version, i) => {
  const [, m, d] = version.start.slice(0, 10).split('-').map(Number)
  const zweite = VERSIONEN[i - 1]?.start.slice(0, 10) === version.start.slice(0, 10)
  return `${d}.${m}.${zweite ? '*' : ''}`
}
export const versionLang = (version) => {
  const [, m, d] = version.start.slice(0, 10).split('-').map(Number)
  return `${d}. ${MONATE[m - 1]}, ${version.start.slice(11)} UTC`
}

const heldenWerte = Object.fromEntries(HELDEN.flatMap((h) => Object.entries({
  name: h.name,
  spiele: n0(h.spiele),
  winrate: d1(h.winrate),
  'winrate-von': d1(h.winrateIv[0]),
  'winrate-bis': d1(h.winrateIv[1]),
  'platz-roh': n0(h.platzRoh),
  staerke: s1(h.staerke),
  'staerke-von': s1(h.staerkeIv[0]),
  'staerke-bis': s1(h.staerkeIv[1]),
  chance: d1(50 + h.staerke),
  platz: n0(h.platz),
  'platz-von': n0(h.platzIv[0]),
  'platz-bis': n0(h.platzIv[1]),
  luecke: d1(h.luecke),
  frueher: d1(h.frueher),
  uebung20: s1(h.uebung20),
  ...Object.fromEntries(h.verlauf.map((v, i) => [`v${i + 1}`, v === null ? 'nicht in den Daten' : s1(v)])),
}).map(([feld, wert]) => [`${h.slug}-${feld}`, wert])))

const stilWerte = Object.fromEntries(STIL.flatMap((s) => {
  const key = s.bereich.toLowerCase().replace(' ', '-')
  return [[`stil-${key}-wieder`, d2(s.wiederholbar)], [`stil-${key}-rang`, d2(s.rang)]]
}))

const versionWerte = Object.fromEntries(VERSIONEN.map((v, i) => [`version-${i + 1}-matches`, n0(v.matches)]))

const F = (key) => FAKTEN[key].wert

export const FILL = {
  ...heldenWerte,
  ...stilWerte,
  ...versionWerte,
  helden: n0(F('helden')),
  'matches-train': n0(F('matchesTrain')),
  'matches-differenz': n0(F('matchesDifferenz')),
  'matches-gesamt': n0(F('matchesGesamt')),
  'matches-val': n0(F('matchesVal')),
  'matches-test': n0(F('matchesTest')),
  'spieler-spiele': n0(F('spielerSpiele')),
  'fenster-anteil': d1(F('fensterAnteil')),
  'fenster-anteil-sep29': d1(F('fensterAnteilSep29')),
  'top-drei': d1(F('topDrei')),
  'vor-fenster': n0(VOR_DEM_FENSTER),
  nullpunkt: s1(F('nullpunkt')),
  gleichlauf: d2(F('gleichlauf')),
  beliebtheit: d2(F('beliebtheit')),
  'beliebtheit-von': d2(FAKTEN.beliebtheit.iv[0]),
  'beliebtheit-bis': d2(FAKTEN.beliebtheit.iv[1]),
  'streuung-geschaetzt': d1(F('streuungGeschaetzt')),
  'fehler-typisch': d1(F('fehlerTypisch')),
  'rang-stufe': d1(F('rangStufe')),
  'vorteil-innen': d1(F('vorteilInnen')),
  'vorteil-spaeter': d1(F('vorteilSpaeter')),
  matchup: d1(F('matchup')),
  'haelften-roh': d2(F('haelftenRoh')),
  'haelften-kurve': d2(F('haelftenKurve')),
  'haelften-rang': d2(F('haelftenRang')),
  'haelften-grenze': d2(GRENZEN.haelften),
  'uebung-schnitt': s1(F('uebungSchnitt')),
  'uebung-weiter': s1(UEBUNG_WEITER),
  aktivitaet: d1(Math.abs(F('aktivitaet'))),
  'stil-accounts': n0(F('stilAccounts')),
  'stil-statistiken': n0(F('stilStatistiken')),
  'stil-ziel': d2(GRENZEN.stilRang),
  'pruef-zeilen': n0(FAKTEN.pruefZeilen.n),
  'pruef-geaendert': n0(F('pruefZeilen')),
}
