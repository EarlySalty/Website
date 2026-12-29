// Diagramme und Tabellen für beide Sprachfassungen. Die Sprache kommt aus <html lang>.
import { DATEN } from './data.js'
import { LABELS, formatter, r1, rangName, werte } from './fill.js'
import { GOLD, TEAL, svgEl, escapeHtml, buildTable, createCharts } from '../../src/charts.js'

const LANG = document.documentElement.lang.toLowerCase().startsWith('en') ? 'en' : 'de'
const L = LABELS[LANG]
const { n0, p1, s1 } = formatter(LANG)
const RED = '#c9664c'
const charts = createCharts({ prefix: 'bl', tooltipMinTop: 150 })
const { chartFrame, attachTooltip, legend } = charts
const q = (sel) => document.querySelector(sel)

const T = {
  de: {
    winrate: 'Winrate', intervall: 'Bereich (95 %)', einsaetze: 'Einsätze', accounts: 'Accounts', punkte: 'Punkte',
    abweichung: 'Abweichung vom eigenen Schnitt', wr20: 'Winrate der 20 Matches davor', rang: 'Rang im Schnitt',
    serieVet: 'alle Spieler mit 30+ Tagen in den Daten', serieAsc: 'davon ab Ascendant 1',
    spiele30: 'Matches in 30 Tagen', tage: 'aktive Tage', basis: 'Eigene Winrate an anderen Tagen', echt: 'Winrate in der Situation',
    teamWr: 'Team-Winrate', gleich: 'bei gleichem Rangschnitt', teams: 'Teams', bis: 'bis',
    zeigen: 'Als Tabelle anzeigen', verbergen: 'Tabelle ausblenden',
    achseFrequenz: 'Matches in den 30 Tagen davor',
  },
  en: {
    winrate: 'Win rate', intervall: 'Range (95%)', einsaetze: 'Player games', accounts: 'Accounts', punkte: 'points',
    abweichung: 'Difference from own average', wr20: 'Win rate in the 20 matches before', rang: 'Average rank',
    serieVet: 'all players with 30+ days in the data', serieAsc: 'of those, Ascendant 1 and up',
    spiele30: 'Matches in 30 days', tage: 'Active days', basis: 'Own win rate on other days', echt: 'Win rate in this spot',
    teamWr: 'Team win rate', gleich: 'with equal average rank', teams: 'Teams', bis: 'to',
    zeigen: 'Show as table', verbergen: 'Hide table',
    achseFrequenz: 'Matches in the previous 30 days',
  },
}[LANG]

const pct = (v) => (LANG === 'de' ? `${p1(v)} %` : `${p1(v)}%`)
const range = (ci, f) => `${f(ci[0])} ${T.bis} ${f(ci[1])}`

const text = (svg, x, y, value, cls, anchor = 'middle') => {
  const node = svgEl('text', { x, y, 'text-anchor': anchor, class: cls })
  node.textContent = value
  svg.appendChild(node)
}

const mark = (svg, idx, name, attrs) => {
  const node = svgEl(name, { class: 'bl-mark', ...attrs })
  node.dataset.idx = String(idx)
  svg.appendChild(node)
}

const hit = (svg, idx, x, y, width, height) => {
  const rect = svgEl('rect', { x, y, width, height, fill: 'none', 'pointer-events': 'all', class: 'bl-hit' })
  rect.dataset.idx = String(idx)
  svg.appendChild(rect)
}

const host = (name) => q(`[data-chart="${name}"]`)

// Statischer Text: dieselben Werte wie im HTML, hier nur zur Sicherheit erneut gesetzt.
const FILL = werte(LANG)
document.querySelectorAll('[data-fill]').forEach((el) => {
  const value = FILL[el.dataset.fill]
  if (value !== undefined) el.textContent = value
})

/* Winrate nach Spielfrequenz: zwei Reihen mit Unsicherheitsbereich. */
function renderFrequenz() {
  const el = host('frequenz')
  if (!el) return
  const vet = DATEN.frequenz_veteranen
  const asc = DATEN.frequenz_ascendant
  const f = chartFrame(el, {
    height: 330, padL: 52, padR: 16, padT: 18, padB: 58,
    ariaLabel: el.dataset.aria,
  })
  const lo = 48
  const hi = 55
  const slot = f.plotW / vet.length
  const x = (i) => f.padL + slot * (i + 0.5)
  const y = (v) => f.padT + (1 - (v - lo) / (hi - lo)) * f.plotH
  for (let t = lo; t <= hi; t += 1) {
    f.svg.appendChild(svgEl('line', { x1: f.padL, x2: f.W - f.padR, y1: y(t), y2: y(t), class: t === 50 ? 'hs-zero' : 'bl-grid-line' }))
    text(f.svg, f.padL - 8, y(t) + 4, pct(t).replace(/[,.]0/, ''), 'bl-axis-label', 'end')
  }
  L.frequenzKurz.forEach((label, i) => text(f.svg, x(i), f.H - 34, label, 'bl-axis-label'))
  text(f.svg, f.padL + f.plotW / 2, f.H - 10, T.achseFrequenz, 'bl-axis-label')
  const serie = (rows, color, dx, labelDy) => {
    const pts = rows.map((r, i) => `${x(i) + dx},${y(r.wr)}`).join(' ')
    f.svg.appendChild(svgEl('polyline', { points: pts, fill: 'none', stroke: color, 'stroke-width': 2.2, 'stroke-opacity': 0.85 }))
    rows.forEach((r, i) => {
      f.svg.appendChild(svgEl('line', { x1: x(i) + dx, x2: x(i) + dx, y1: y(Math.min(hi, r.ci[1])), y2: y(Math.max(lo, r.ci[0])), stroke: color, 'stroke-width': 1.6, 'stroke-opacity': 0.55 }))
      mark(f.svg, i, 'circle', { cx: x(i) + dx, cy: y(r.wr), r: 4.6, fill: color })
      text(f.svg, x(i) + dx, y(r.wr) + labelDy, p1(r.wr), 'bl-value-label')
    })
  }
  serie(vet, TEAL, -6, 18)
  serie(asc, GOLD, 6, -10)
  vet.forEach((_, i) => hit(f.svg, i, x(i) - slot / 2, f.padT, slot, f.plotH))
  attachTooltip(el, f.svg, vet.map((r, i) => ({
    key: escapeHtml(L.frequenz[i]),
    tip: [
      [T.serieVet, `${pct(r.wr)} (${range(r.ci, p1)})`, TEAL],
      [T.serieAsc, `${pct(asc[i].wr)} (${range(asc[i].ci, p1)})`, GOLD],
    ],
  })))
  legend(el, [[T.serieVet, TEAL], [T.serieAsc, GOLD]])
  buildTable('frequenz', [T.spiele30, `${T.winrate}: ${T.serieVet}`, T.einsaetze, `${T.winrate}: ${T.serieAsc}`, T.einsaetze, `${T.wr20} (Ascendant+)`, `${T.rang} (Ascendant+)`],
    vet.map((r, i) => [
      escapeHtml(L.frequenz[i]),
      `${pct(r.wr)}<small>${range(r.ci, p1)}</small>`, n0(r.n),
      `${pct(asc[i].wr)}<small>${range(asc[i].ci, p1)}</small>`, n0(asc[i].n),
      pct(asc[i].wr20), rangName(asc[i].rang),
    ]))
}

/*
 * Waagrechte Zeilen mit Balken von einem Bezugswert (50 % oder 0 Punkte) aus,
 * dazu der Unsicherheitsbereich als Strich.
 */
function renderZeilen(name, rows, opts) {
  const el = host(name)
  if (!el) return
  el.replaceChildren()
  // Breite folgt dem Platz, damit die Schrift auf dem Handy lesbar bleibt.
  // Unter 560 px steht die Beschriftung über dem Balken statt links daneben.
  const W = Math.round(Math.max(300, Math.min(760, el.clientWidth || 760)))
  const eng = W < 560
  const rowH = eng ? 46 : 30
  const padL = eng ? 6 : (opts.padL || 232)
  const padR = 58
  const padT = 26
  const H = rows.length * rowH + padT + 26
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': el.dataset.aria, preserveAspectRatio: 'xMidYMid meet' })
  el.appendChild(svg)
  const plotW = W - padL - padR
  const { lo, hi, ref } = opts
  const step = eng ? opts.step * 2 : opts.step
  const x = (v) => padL + ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * plotW
  const tick = (v) => (ref === 50 ? pct(v) : s1(v)).replace(/[,.]0(?=\D|$)/, '')
  // Ticks vom Bezugswert aus, damit die 50-%- oder Null-Linie bei jeder Schrittweite steht.
  const ticks = []
  for (let t = ref; t >= lo - 1e-9; t -= step) ticks.push(Math.round(t * 10) / 10)
  for (let t = ref + step; t <= hi + 1e-9; t += step) ticks.push(Math.round(t * 10) / 10)
  ticks.forEach((v) => {
    svg.appendChild(svgEl('line', { x1: x(v), x2: x(v), y1: padT, y2: H - 26, class: v === ref ? 'hs-zero' : 'bl-grid-line' }))
    text(svg, x(v), 16, v === 0 ? '0' : tick(v), 'bl-axis-label', eng && x(v) - padL < 20 ? 'start' : 'middle')
  })
  rows.forEach((r, i) => {
    const top = padT + rowH * i
    const yc = eng ? top + 31 : top + rowH / 2
    // Werte, die gerundet auf dem Bezugswert liegen, bekommen keine Richtungsfarbe.
    const shown = r1(r.value)
    const color = shown === ref ? '#8d867a' : (shown > ref ? TEAL : RED)
    if (eng) text(svg, padL, top + 14, r.label, 'hs-row-name', 'start')
    else text(svg, padL - 12, yc + 4.5, r.label, 'hs-row-name', 'end')
    const x0 = x(ref)
    const x1 = x(r.value)
    mark(svg, i, 'rect', { x: Math.min(x0, x1), y: yc - 7, width: Math.max(2, Math.abs(x1 - x0)), height: 14, rx: 3, fill: color, 'fill-opacity': 0.82 })
    if (r.ci) {
      svg.appendChild(svgEl('line', { x1: x(r.ci[0]), x2: x(r.ci[1]), y1: yc, y2: yc, stroke: '#f2eee6', 'stroke-width': 1.4, 'stroke-opacity': 0.7 }))
    }
    text(svg, W - 6, yc + 4.5, r.display, 'bl-value-label', 'end')
    hit(svg, i, 0, top, W, rowH)
  })
  attachTooltip(el, svg, rows.map((r) => ({ key: escapeHtml(r.label), tip: r.tip })))
}

const wrRow = (label, r) => ({
  label, value: r.wr, ci: r.ci, display: pct(r.wr),
  tip: [[T.winrate, pct(r.wr)], [T.intervall, range(r.ci, p1)], [T.einsaetze, n0(r.n)]],
})
const deltaRow = (label, r) => ({
  label, value: r.delta, ci: r.ci, display: s1(r.delta),
  tip: [[T.abweichung, `${s1(r.delta)} ${T.punkte}`], [T.intervall, range(r.ci, s1)], [T.einsaetze, n0(r.n)]],
})

function renderRows() {
  const routine = DATEN.routine
  renderZeilen('routine', routine.map((r, i) => wrRow(L.routine[i], r)), { lo: 46, hi: 54, ref: 50, step: 1, padL: 200 })
  renderZeilen('woche', DATEN.fe_woche.map((r) => deltaRow(L.woche[r.stufe], r)), { lo: -1, hi: 2.5, ref: 0, step: 0.5, padL: 200 })
  renderZeilen('session', DATEN.fe_session.map((r) => deltaRow(L.session[r.stufe - 1], r)), { lo: -1.5, hi: 1, ref: 0, step: 0.5, padL: 160 })
  renderZeilen('pause', DATEN.fe_pause.map((r) => deltaRow(L.pause[r.stufe], r)), { lo: -1.5, hi: 2.5, ref: 0, step: 0.5, padL: 180 })
  renderZeilen('heldfe', DATEN.fe_held.map((r) => deltaRow(L.heldFe[r.stufe], r)), { lo: -2.5, hi: 2.5, ref: 0, step: 0.5, padL: 160 })
  renderZeilen('tilt', DATEN.tilt.map((r) => ({
    ...deltaRow(L.tilt[r.stufe], r),
    tip: [[T.abweichung, `${s1(r.delta)} ${T.punkte}`], [T.intervall, range(r.ci, s1)], [T.echt, pct(r.wr)], [T.basis, pct(r.basis)], [T.einsaetze, n0(r.n)]],
  })), { lo: -1.5, hi: 1, ref: 0, step: 0.5, padL: 210 })
  renderZeilen('team', DATEN.team.map((r) => ({
    label: L.team[r.merkmal], value: r.wr, ci: r.ci, display: pct(r.wr),
    tip: [[T.teamWr, `${pct(r.wr)} (${range(r.ci, p1)})`], [T.gleich, pct(r.wr_gleich)], [T.teams, n0(r.n)]],
  })), { lo: 43, hi: 53, ref: 50, step: 1, padL: 300 })
  renderZeilen('held', DATEN.held_anteil.map((r, i) => wrRow(L.heldAnteil[i], r)), { lo: 45, hi: 54, ref: 50, step: 1, padL: 230 })
}

function renderTables() {
  buildTable('routine', ['', T.winrate, T.einsaetze, T.accounts, T.spiele30, T.tage],
    DATEN.routine.map((r, i) => [escapeHtml(L.routine[i]), `${pct(r.wr)}<small>${range(r.ci, p1)}</small>`, n0(r.n), n0(r.accounts), p1(r.spiele30), p1(r.tage)]))
  const fe = (name, rows, label) => buildTable(name, ['', T.abweichung, T.intervall, T.einsaetze],
    rows.map((r) => [escapeHtml(label(r)), `${s1(r.delta)} ${T.punkte}`, range(r.ci, s1), n0(r.n)]))
  fe('woche', DATEN.fe_woche, (r) => L.woche[r.stufe])
  fe('session', DATEN.fe_session, (r) => L.session[r.stufe - 1])
  fe('pause', DATEN.fe_pause, (r) => L.pause[r.stufe])
  fe('heldfe', DATEN.fe_held, (r) => L.heldFe[r.stufe])
  buildTable('tilt', ['', T.echt, T.basis, T.abweichung, T.intervall, T.einsaetze],
    DATEN.tilt.map((r) => [escapeHtml(L.tilt[r.stufe]), pct(r.wr), pct(r.basis), `${s1(r.delta)} ${T.punkte}`, range(r.ci, s1), n0(r.n)]))
  buildTable('team', ['', T.teamWr, T.intervall, T.teams, `${T.teamWr}, ${T.gleich}`],
    DATEN.team.map((r) => [escapeHtml(L.team[r.merkmal]), pct(r.wr), range(r.ci, p1), n0(r.n), pct(r.wr_gleich)]))
  buildTable('held', ['', T.winrate, T.intervall, T.einsaetze],
    DATEN.held_anteil.map((r, i) => [escapeHtml(L.heldAnteil[i]), pct(r.wr), range(r.ci, p1), n0(r.n)]))
  buildTable('heldspiele', ['', T.winrate, T.intervall, T.einsaetze],
    DATEN.held_spiele.map((r, i) => [escapeHtml(L.heldSpiele[i]), pct(r.wr), range(r.ci, p1), n0(r.n)]))
}

function wireToggles() {
  document.querySelectorAll('.bl-table-toggle').forEach((btn) => {
    btn.addEventListener('click', () => {
      const wrap = q(`[data-table="${btn.dataset.tableFor}"]`)
      if (!wrap) return
      const open = wrap.classList.toggle('is-open')
      btn.setAttribute('aria-expanded', String(open))
      btn.textContent = open ? T.verbergen : (btn.dataset.show || T.zeigen)
    })
  })
}

renderFrequenz()
renderRows()
renderTables()
wireToggles()

// Zeilendiagramme passen ihre Breite an; bei einer neuen Breite neu zeichnen.
let breite = window.innerWidth
let warte = 0
window.addEventListener('resize', () => {
  cancelAnimationFrame(warte)
  warte = requestAnimationFrame(() => {
    if (window.innerWidth === breite) return
    breite = window.innerWidth
    renderRows()
  })
})
