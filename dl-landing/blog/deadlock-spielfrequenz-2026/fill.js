// Zahlen und Beschriftungen für beide Sprachfassungen. Ohne DOM, damit dieselben
// Werte auch den statischen Text im HTML erzeugen (scripts/fill-static.mjs im
// Task-Ordner) und Fließtext, Kacheln, Diagramme und Tabellen nie auseinanderlaufen.
import { DATEN } from './data.js'

const LOCALE = { de: 'de-DE', en: 'en-US' }

// Kaufmännisch runden auf eine Nachkommastelle, auch bei Werten wie 49,55,
// die als Gleitkommazahl knapp darunter liegen.
export const r1 = (x) => Math.sign(x) * Math.round(Number((Math.abs(x) * 10).toFixed(6))) / 10

export function formatter(lang) {
  const loc = LOCALE[lang]
  const f0 = new Intl.NumberFormat(loc, { maximumFractionDigits: 0 })
  const f1 = new Intl.NumberFormat(loc, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const n0 = (n) => f0.format(n)
  const p1 = (n) => f1.format(r1(n)).replace('-', '−')
  const s1 = (n) => {
    const v = r1(n)
    if (v === 0) return f1.format(0)
    return `${v < 0 ? '−' : '+'}${f1.format(Math.abs(v))}`
  }
  return { n0, p1, s1 }
}

const STUFEN = ['Initiate', 'Seeker', 'Alchemist', 'Arcanist', 'Ritualist', 'Emissary', 'Archon', 'Oracle', 'Phantom', 'Ascendant', 'Eternus']
export const rangName = (ord) => {
  const o = Math.round(ord)
  return `${STUFEN[Math.floor((o - 1) / 6)]} ${((o - 1) % 6) + 1}`
}

export const LABELS = {
  de: {
    frequenz: ['1–6 (≈ 1 pro Woche)', '7–15 (2–3 pro Woche)', '16–24 (fast täglich)', '25–35 (≈ 1 pro Tag)', '36–60 (1–2 pro Tag)', '61–120 (2–4 pro Tag)', '121–210 (4–7 pro Tag)', '211+ (über 7 pro Tag)'],
    frequenzKurz: ['1–6', '7–15', '16–24', '25–35', '36–60', '61–120', '121–210', '211+'],
    routine: ['an 18+ Tagen gespielt', 'an 12–17 Tagen', 'an 7–11 Tagen', 'an höchstens 6 Tagen'],
    woche: ['0 Matches', '1–3 Matches', '4–8 (≈ 1 pro Tag)', '9–16 (≈ 2 pro Tag)', '17–30 (3–4 pro Tag)', '31–50 (5–7 pro Tag)', '51+ (über 7 pro Tag)'],
    session: ['Match 1', 'Match 2', 'Match 3', 'Match 4', 'Match 5', 'Match 6–7', 'Match 8–10', 'Match 11+'],
    pause: ['unter 30 Minuten', '30 Min. bis 2 Std.', '2 bis 12 Stunden', '12 bis 24 Stunden', '1 bis 3 Tage', '3 bis 7 Tage', '7 bis 14 Tage', 'über 14 Tage'],
    tilt: { '-3': '3+ Niederlagen in Folge', '-2': '2 Niederlagen in Folge', '-1': '1 Niederlage', 1: '1 Sieg', 2: '2 Siege in Folge', 3: '3+ Siege in Folge' },
    heldAnteil: ['unter 5 % (fremder Held)', '5–15 %', '15–30 %', '30–55 %', '55–80 %', '80 % und mehr (One-Trick)'],
    heldSpiele: ['0 (erstes Mal)', '1–4', '5–14', '15–39', '40–99', '100–249', '250+'],
    heldFe: ['0 (erstes Mal)', '1–4', '5–14', '15–39', '40–99', '100+'],
    team: {
      gruppe: 'Spieler mit Mitspieler aus dem Match davor',
      woche: 'Spieler mit ≈ 1 Match pro Woche',
      tag: 'Spieler mit ≈ 1 Match pro Tag',
      pause7: 'Spieler nach 7+ Tagen Pause',
      grinder: 'Spieler mit über 4 Matches pro Tag',
      marathon: 'Spieler ab Match 8 der Session',
      tilt3: 'Spieler nach 3+ Niederlagen in Folge',
      erstes: 'Spieler zum ersten Mal auf dem Helden',
      fremd: 'Spieler auf fremdem Helden (unter 5 %)',
    },
  },
  en: {
    frequenz: ['1–6 (≈ 1 a week)', '7–15 (2–3 a week)', '16–24 (almost daily)', '25–35 (≈ 1 a day)', '36–60 (1–2 a day)', '61–120 (2–4 a day)', '121–210 (4–7 a day)', '211+ (over 7 a day)'],
    frequenzKurz: ['1–6', '7–15', '16–24', '25–35', '36–60', '61–120', '121–210', '211+'],
    routine: ['played on 18+ days', 'on 12–17 days', 'on 7–11 days', 'on 6 days or fewer'],
    woche: ['0 matches', '1–3 matches', '4–8 (≈ 1 a day)', '9–16 (≈ 2 a day)', '17–30 (3–4 a day)', '31–50 (5–7 a day)', '51+ (over 7 a day)'],
    session: ['Match 1', 'Match 2', 'Match 3', 'Match 4', 'Match 5', 'Match 6–7', 'Match 8–10', 'Match 11+'],
    pause: ['under 30 minutes', '30 min to 2 hours', '2 to 12 hours', '12 to 24 hours', '1 to 3 days', '3 to 7 days', '7 to 14 days', 'over 14 days'],
    tilt: { '-3': '3+ losses in a row', '-2': '2 losses in a row', '-1': '1 loss', 1: '1 win', 2: '2 wins in a row', 3: '3+ wins in a row' },
    heldAnteil: ['under 5% (off-hero)', '5–15%', '15–30%', '30–55%', '55–80%', '80% or more (one-trick)'],
    heldSpiele: ['0 (first time)', '1–4', '5–14', '15–39', '40–99', '100–249', '250+'],
    heldFe: ['0 (first time)', '1–4', '5–14', '15–39', '40–99', '100+'],
    team: {
      gruppe: 'player with a teammate from the last match',
      woche: 'player with ≈ 1 match a week',
      tag: 'player with ≈ 1 match a day',
      pause7: 'player back from a 7+ day break',
      grinder: 'player with over 4 matches a day',
      marathon: 'player in match 8+ of a session',
      tilt3: 'player after 3+ losses in a row',
      erstes: 'player on a hero for the first time',
      fremd: 'player on an off-hero (under 5%)',
    },
  },
}

export const tiltKey = (stufe) => (stufe < 0 ? `m${-stufe}` : `p${stufe}`)

// Alle Werte, die per data-fill im Text stehen.
export function werte(lang) {
  const { n0, p1, s1 } = formatter(lang)
  const D = DATEN
  const F = D.fakten
  const w = {
    'matches-all': n0(F.matches_all),
    'matches-eval': n0(F.matches_eval),
    einsaetze: n0(F.player_matches_eval),
    accounts: n0(F.accounts_eval),
    'einsaetze-vet': n0(F.player_matches_veteran),
    'accounts-vet': n0(F.accounts_veteran),
    'fe-einsaetze': n0(F.fe_rows),
    'fe-accounts': n0(F.fe_accounts),
  }
  const add = (prefix, rows, felder) => rows.forEach((r) => {
    const key = `${prefix}-${r.stufe}`
    Object.entries(felder).forEach(([feld, fn]) => { w[`${key}-${feld}`] = fn(r) })
  })
  const wrFelder = { wr: (r) => p1(r.wr), von: (r) => p1(r.ci[0]), bis: (r) => p1(r.ci[1]), n: (r) => n0(r.n) }
  add('vet', D.frequenz_veteranen, { ...wrFelder, wr20: (r) => p1(r.wr20), rang: (r) => rangName(r.rang), accounts: (r) => n0(r.accounts) })
  add('asc', D.frequenz_ascendant, { ...wrFelder, wr20: (r) => p1(r.wr20), rang: (r) => rangName(r.rang), accounts: (r) => n0(r.accounts) })
  add('routine', D.routine, { ...wrFelder, accounts: (r) => n0(r.accounts) })
  add('einspiel', D.ein_spiel_tage, wrFelder)
  D.stopp_nach_spiel1.forEach((r) => { w[`stopp-${r.gewonnen}`] = p1(r.stopp) })
  const deltaFelder = { delta: (r) => s1(r.delta), von: (r) => s1(r.ci[0]), bis: (r) => s1(r.ci[1]), n: (r) => n0(r.n) }
  add('woche', D.fe_woche, deltaFelder)
  add('session', D.fe_session, deltaFelder)
  add('pause', D.fe_pause, deltaFelder)
  add('heldfe', D.fe_held, deltaFelder)
  D.tilt.forEach((r) => {
    const key = `tilt-${tiltKey(r.stufe)}`
    w[`${key}-delta`] = s1(r.delta)
    w[`${key}-wr`] = p1(r.wr)
    w[`${key}-basis`] = p1(r.basis)
    w[`${key}-n`] = n0(r.n)
  })
  add('anteil', D.held_anteil, wrFelder)
  add('spiele', D.held_spiele, wrFelder)
  D.team.forEach((r) => {
    const key = `team-${r.merkmal}`
    w[`${key}-wr`] = p1(r.wr)
    w[`${key}-von`] = p1(r.ci[0])
    w[`${key}-bis`] = p1(r.ci[1])
    w[`${key}-n`] = n0(r.n)
    w[`${key}-gleich`] = p1(r.wr_gleich)
  })
  // Abstände immer aus den angezeigten, gerundeten Werten, damit Leser nachrechnen können.
  const diff = (a, b) => p1(r1(a) - r1(b))
  const vet = D.frequenz_veteranen
  const asc = D.frequenz_ascendant
  w['abstand-vet'] = diff(vet[3].wr, vet[7].wr)
  w['abstand-asc'] = diff(asc[3].wr, asc[7].wr)
  w['abstand-routine'] = diff(D.routine[3].wr, D.routine[0].wr)
  w['abstand-anteil'] = diff(D.held_anteil[4].wr, D.held_anteil[0].wr)
  return w
}
