import { CHARTS, LIMITS } from './data.js'
import { FILL, QUIZ, TRAP, FACT, checkCard, dec1, dec2, dec3, int, parseAnswers, parseChecks, quizCard, score, signed, writeAnswers, writeChecks } from './fill.js'
import { GOLD, TEAL, buildTable, createCharts, svgEl, wireTableToggles } from '../../src/charts.js'
import { keepTooltipsVisible } from '../deadlock-item-ki-2026/scroll-tooltips.js'
import { wireShare } from '../../src/share-card.js'

const RUST = '#c9664c'
const { chartFrame, attachTooltip, legend } = createCharts({ prefix: 'bl', tooltipMinTop: 150 })
const byId = (id) => document.getElementById(id)
const chartHost = (name) => document.querySelector(`[data-chart="${name}"]`)
const souls = (price) => `${int(price)} Souls`
const points = (n) => `${signed(n)} Punkte`

const addText = (svg, content, attrs) => {
  const node = svgEl('text', attrs)
  node.textContent = content
  svg.appendChild(node)
}

const addHit = (svg, idx, attrs) => {
  const hit = svgEl('rect', { ...attrs, fill: 'none', 'pointer-events': 'all', class: 'bl-hit' })
  hit.dataset.idx = String(idx)
  svg.appendChild(hit)
}

const addMark = (svg, idx, name, attrs) => {
  const mark = svgEl(name, { ...attrs, class: 'bl-mark' })
  mark.dataset.idx = String(idx)
  svg.appendChild(mark)
}

function drawPriceChart() {
  const host = chartHost('preis')
  const frame = chartFrame(host, { height: 300, padL: 52, padR: 16, padT: 26, padB: 40, ariaLabel: `Mittlerer roher Winrate-Abstand je Preisstufe: 800 Souls ${FILL.tier800}, 1.600 Souls ${FILL.tier1600}, 3.200 Souls ${FILL.tier3200}, 6.400 Souls ${FILL.tier6400} Punkte.` })
  const [min, max] = [-2, 6]
  const y = (v) => frame.padT + ((max - v) / (max - min)) * frame.plotH
  for (let tick = min; tick <= max; tick += 2) {
    frame.svg.appendChild(svgEl('line', { x1: frame.padL, x2: frame.W - frame.padR, y1: y(tick), y2: y(tick), stroke: tick ? 'rgba(201,168,106,0.13)' : '#8d867a', 'stroke-width': tick ? 1 : 1.4 }))
    addText(frame.svg, tick ? signed(tick, int) : '0', { x: frame.padL - 10, y: y(tick) + 4.5, 'text-anchor': 'end', class: 'wf-axis' })
  }
  const slot = frame.plotW / CHARTS.price.length
  const width = 74
  const rows = CHARTS.price.map((row, i) => {
    const center = frame.padL + slot * (i + 0.5)
    const top = Math.min(y(0), y(row.raw_gap))
    addMark(frame.svg, i, 'rect', { x: center - width / 2, y: top, width, height: Math.abs(y(row.raw_gap) - y(0)), rx: 3, fill: GOLD })
    addText(frame.svg, signed(row.raw_gap), { x: center, y: row.raw_gap > 0 ? top - 8 : y(row.raw_gap) + 18, 'text-anchor': 'middle', class: 'wf-value' })
    addText(frame.svg, souls(row.price), { x: center, y: frame.H - 10, 'text-anchor': 'middle', class: 'wf-name' })
    addHit(frame.svg, i, { x: center - slot / 2, y: frame.padT, width: slot, height: frame.plotH })
    return { key: souls(row.price), tip: [['Roher Abstand', points(row.raw_gap), GOLD], ['Items', int(row.items)]] }
  })
  attachTooltip(host, frame.svg, rows)
  buildTable('preis', ['Preis', 'Items', 'Training, hoher Rang', 'Gesamte Historie, hoher Rang', 'Alle Ränge, Rang meist unbekannt'], CHARTS.price.map((row, i) => [
    souls(row.price), int(row.items), signed(row.raw_gap), signed(CHARTS.priceHistory[i].raw_gap), signed(CHARTS.priceAllRanks[i].raw_gap),
  ]))
}

function drawTicks(frame, { x, ticks, tickLabel, zero }) {
  const bottom = frame.padT + frame.plotH
  ticks.forEach((tick) => {
    frame.svg.appendChild(svgEl('line', { x1: x(tick), x2: x(tick), y1: frame.padT, y2: bottom, stroke: tick === zero ? '#8d867a' : 'rgba(201,168,106,0.13)', 'stroke-width': tick === zero ? 1.4 : 1 }))
    addText(frame.svg, tickLabel(tick), { x: x(tick), y: frame.H - 10, 'text-anchor': 'middle', class: 'wf-axis' })
  })
}

function drawReference(frame, x, reference, rowHeight) {
  if (!reference) return
  const position = x(reference.at)
  const top = frame.padT + (reference.fromRow ?? 0) * rowHeight
  frame.svg.appendChild(svgEl('line', { x1: position, x2: position, y1: reference.fromRow ? top : top - 6, y2: frame.padT + frame.plotH, stroke: RUST, 'stroke-width': 2, 'stroke-dasharray': '6 4' }))
  addText(frame.svg, reference.label, reference.fromRow
    ? { x: position + 8, y: top + 9, class: 'wf-limit' }
    : { x: position, y: top - 13, 'text-anchor': 'middle', class: 'wf-limit' })
}

function drawInterval(frame, row, i, x, middle) {
  const color = row.color || GOLD
  addMark(frame.svg, i, 'path', { d: `M${x(row.low)} ${middle} H${x(row.high)} M${x(row.low)} ${middle - 7} v14 M${x(row.high)} ${middle - 7} v14`, stroke: color, 'stroke-width': 2.4, fill: 'none' })
  addMark(frame.svg, i, 'circle', { cx: x(row.value), cy: middle, r: 7, fill: color })
}

function drawBar(frame, row, i, x, zero, middle) {
  const left = Math.min(x(zero), x(row.value))
  addMark(frame.svg, i, 'rect', { x: left, y: middle - 10, width: Math.abs(x(row.value) - x(zero)), height: 20, rx: 3, fill: row.color || GOLD })
}

function drawRows(name, rows, options) {
  const host = chartHost(name)
  const { min, max, ticks, tickLabel, rowHeight = 46, reference, ariaLabel, labelWidth = 230, zero = 0 } = options
  const padT = reference ? 34 : 12
  const frame = chartFrame(host, { height: padT + rows.length * rowHeight + 34, padL: labelWidth, padR: 78, padT, padB: 34, ariaLabel })
  const x = (v) => frame.padL + ((v - min) / (max - min)) * frame.plotW
  drawTicks(frame, { x, ticks, tickLabel, zero })
  rows.forEach((row, i) => {
    const middle = frame.padT + rowHeight * (i + 0.5)
    addText(frame.svg, row.label, { x: 0, y: row.sub ? middle - 2 : middle + 5, class: 'wf-name' })
    if (row.sub) addText(frame.svg, row.sub, { x: 0, y: middle + 15, class: 'wf-sub' })
    if (row.low === undefined) drawBar(frame, row, i, x, zero, middle)
    else drawInterval(frame, row, i, x, middle)
    addText(frame.svg, row.display, { x: frame.W, y: middle + 5, 'text-anchor': 'end', class: 'wf-value' })
    addHit(frame.svg, i, { x: 0, y: middle - rowHeight / 2, width: frame.W, height: rowHeight })
  })
  drawReference(frame, x, reference, rowHeight)
  attachTooltip(host, frame.svg, rows.map((row) => ({ key: row.label, tip: row.tip })))
  return host
}

function drawPlaceboChart() {
  const names = ['Match-Nummer', 'Soul-Verlauf vor dem Kauf', 'Bekannter Account']
  const ranges = [[LIMITS.parity_low, LIMITS.parity_high], [0, LIMITS.pre_z], [0, LIMITS.pre_z]]
  const allowed = ranges.map(([low, high]) => (low ? `${dec2(low)} bis ${dec2(high)}` : `höchstens ${dec2(high)}`))
  const passed = (value, [low, high]) => value >= low && value <= high
  const rows = CHARTS.placebo.map((row, i) => ({
    label: names[i], sub: passed(row.z_spread, ranges[i]) ? 'im erlaubten Bereich' : 'über der Grenze', value: row.z_spread, display: dec3(row.z_spread),
    tip: [['Streuung', dec3(row.z_spread), GOLD], ['Erlaubt', allowed[i]]],
  }))
  drawRows('placebo', rows, {
    min: 0, max: 2.2, ticks: [0, 0.5, 1, 1.5, 2], tickLabel: dec1, rowHeight: 52, reference: { at: LIMITS.pre_z, label: `Grenze ${FILL.zLimit}`, fromRow: 1 },
    ariaLabel: `Streuung der Placebo-Ergebnisse: Match-Nummer ${FILL.parity}, Soul-Verlauf ${FILL.trendZ}, bekannter Account ${FILL.accountZ}. Die Grenze für die beiden letzten liegt bei ${FILL.zLimit}.`,
  })
  buildTable('placebo', ['Fangfrage', 'Streuung', 'Erlaubt'], rows.map((row, i) => [row.label, row.display, allowed[i]]))
}

function drawAgreementChart() {
  const names = [['Auffällige Items', 'mit klarem Signal im Training'], ['Alle Items', 'über alle Helden'], ['Held und Item zusammen', 'Paare, jedes einzeln'], ['Nur der Helden-Anteil', 'Paare, ohne allgemeines Muster']]
  const rows = CHARTS.agreement.map((row, i) => ({
    label: names[i][0], sub: `${int(row.n)} ${names[i][1]}`, value: row.observed, display: `${dec1(row.observed)} %`,
    tip: [['Gleiche Richtung', `${dec1(row.observed)} %`, GOLD], ['Verglichen', int(row.n)]],
  }))
  drawRows('richtung', rows, {
    min: 0, max: 100, ticks: [0, 25, 50, 75, 100], tickLabel: (tick) => `${int(tick)} %`, rowHeight: 52, reference: { at: 50, label: 'Münzwurf 50 %' },
    ariaLabel: `Gleiche Richtung in späteren Partien: auffällige Items ${FILL.strongShare} Prozent, alle Items ${FILL.allShare} Prozent, Held und Item zusammen ${dec1(CHARTS.agreement[2].observed)} Prozent, nur der Helden-Anteil ${FILL.heroOnly} Prozent.`,
  })
  buildTable('richtung', ['Gruppe', 'Anzahl', 'Gleiche Richtung'], rows.map((row, i) => [`${names[i][0]}, ${names[i][1]}`, int(CHARTS.agreement[i].n), row.display]))
}

const NOVA_NAMES = {
  v1: 'v1, seit 2024 (zurückgezogen)', 'v1.1': 'v1.1 (zurückgezogen)', 'v1.1 all ranks': 'v1.1, alle Ränge (zurückgezogen)', 'v1.3 all ranks': 'v1.3, alle Ränge',
}

function drawNovaChart() {
  const comparable = CHARTS.nova.filter((row) => ['v1.4', 'v2.0'].includes(row.version))
  const rows = comparable.map((row) => {
    const training = row.period === 'training'
    const color = training ? GOLD : TEAL
    return {
      label: `${training ? 'Training' : 'Spätere Partien'}, ${row.version}`, sub: `${int(row.buys)} Käufe`, value: row.value, low: row.low, high: row.high, color, display: signed(row.value),
      tip: [['Wert', points(row.value), color], ['Fehlerspanne', `${signed(row.low)} bis ${signed(row.high)}`], ['Käufe', int(row.buys)]],
    }
  })
  const host = drawRows('nova', rows, {
    min: -10, max: 5, ticks: [-10, -5, 0, 5], tickLabel: (tick) => (tick ? signed(tick, int) : '0'), rowHeight: 54,
    ariaLabel: `Healing Nova: ${rows.map((row) => `${row.label} ${row.display} Punkte, Spanne ${signed(row.low)} bis ${signed(row.high)}`).join('. ')}.`,
  })
  legend(host, [['Training vor dem 30. November', GOLD], ['Spätere Partien ab dem 10. Dezember', TEAL]])
  buildTable('nova', ['Version', 'Zeitraum', 'Wert', 'Fehlerspanne', 'Käufe'], CHARTS.nova.map((row) => [
    NOVA_NAMES[row.version] || row.version, row.period === 'training' ? 'Training' : 'spätere Partien', signed(row.value), `${signed(row.low)} bis ${signed(row.high)}`, int(row.buys),
  ]))
}

function drawExampleChart() {
  const rows = CHARTS.examples.map((row) => ({
    label: row.item, value: row.raw_gap, display: signed(row.raw_gap),
    tip: [['Roher Abstand', points(row.raw_gap), GOLD], ['Gegen gleichen Preis', points(row.same_price)], ['Winrate der Käufer', `${dec2(row.win_rate)} %`], ['Käufe', int(row.buys)]],
  }))
  drawRows('beispiele', rows, {
    min: -10, max: 15, ticks: [-10, -5, 0, 5, 10, 15], tickLabel: (tick) => (tick ? signed(tick, int) : '0'), rowHeight: 31, labelWidth: 150,
    ariaLabel: `Rohe Winrate-Abstände: ${rows.map((row) => `${row.label} ${row.display}`).join(', ')}. Beobachtungen, kein Beweis für Item-Stärke.`,
  })
  buildTable('beispiele', ['Item', 'Preis', 'Käufe', 'Winrate der Käufer', 'Roher Abstand', 'Gegen gleichen Preis'], CHARTS.examples.map((row) => [
    row.item, souls(row.price), int(row.buys), `${dec2(row.win_rate)} %`, signed(row.raw_gap), signed(row.same_price),
  ]))
}

function wireLeakToggle() {
  const buttons = [...byId('leck-toggle').querySelectorAll('button')]
  const panels = [...document.querySelectorAll('[data-arch]')]
  buttons.forEach((button) => button.addEventListener('click', () => {
    buttons.forEach((other) => {
      const active = other === button
      other.classList.toggle('is-active', active)
      other.setAttribute('aria-pressed', String(active))
    })
    panels.forEach((panel) => { panel.hidden = panel.dataset.arch !== button.dataset.mode })
  }))
}

const readParam = (name) => new URLSearchParams(window.location.search).get(name)

const writeParam = (name, value) => {
  const url = new URL(window.location.href)
  if (value) url.searchParams.set(name, value)
  else url.searchParams.delete(name)
  window.history.replaceState(null, '', url)
}

const shareUrl = (name, value, anchor) => `${window.location.origin}${window.location.pathname}?${name}=${value}#${anchor}`

const LABELS = { [TRAP]: 'Falle', [FACT]: 'Fakt' }

const progressDots = (answers, current) => `<div class="wf-quiz-dots" aria-hidden="true">${QUIZ.map((round, i) => {
  const state = answers[i] ? (answers[i] === round.answer ? 'right' : 'wrong') : (i === current ? 'now' : '')
  return `<i data-state="${state}"></i>`
}).join('')}</div>`

const roundView = (answers, current) => {
  const round = QUIZ[current]
  const given = answers[current]
  const choices = [TRAP, FACT].map((kind) => `<button type="button" data-answer="${kind}" aria-pressed="${given === kind}" ${given ? 'disabled' : ''}>${LABELS[kind]}</button>`).join('')
  return `
    <div class="wf-quiz-top"><span>Runde ${current + 1} von ${QUIZ.length}</span><span>${score(answers).total.right} richtig</span></div>
    ${progressDots(answers, current)}
    <h3 tabindex="-1">${round.item}</h3>
    <dl class="wf-quiz-stats">${round.stats.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join('')}</dl>
    <p class="wf-quiz-claim">„${round.claim}“</p>
    <div class="wf-quiz-choices" role="group" aria-label="Falle oder Fakt?">${choices}</div>
    <div class="wf-quiz-answer"></div>`
}

const answerView = (answers, current) => {
  const round = QUIZ[current]
  const right = answers[current] === round.answer
  const last = answers.every(Boolean)
  return `<p id="quiz-antwort"><strong data-tone="${right ? 'right' : 'wrong'}">${right ? 'Richtig' : 'Leider nein'}: Das ist ${round.answer === TRAP ? 'eine Falle' : 'ein Fakt'}.</strong>${round.why}</p>
    <button type="button" class="wf-quiz-next" aria-describedby="quiz-antwort" data-next>${last ? 'Ergebnis ansehen' : 'Nächste Runde'}</button>`
}

const resultView = (answers) => {
  const { total, traps, facts } = score(answers)
  return `
    <div class="wf-quiz-top"><span>Ergebnis</span></div>
    ${progressDots(answers, -1)}
    <h3 class="wf-quiz-result" tabindex="-1">${total.right} von ${total.all} richtig</h3>
    <p class="bl-p">Fallen durchschaut: ${traps.right} von ${traps.all}. Fakten erkannt: ${facts.right} von ${facts.all}.</p>
    <ol class="wf-quiz-rounds">${QUIZ.map((round, i) => `<li><b>${round.item}:</b> „${round.claim}“ Diese Behauptung ist ${round.answer === TRAP ? 'eine Falle' : 'ein Fakt'}, ${answers[i] === round.answer ? 'richtig erkannt' : 'leider daneben'}.</li>`).join('')}</ol>`
}

function wireQuiz() {
  const card = byId('quiz-karte')
  const stage = card.querySelector('[data-quiz-stage]')
  const share = card.querySelector('[data-quiz-share]')
  let answers = parseAnswers(readParam('quiz'))

  const showResult = (focus) => {
    stage.innerHTML = resultView(answers)
    share.hidden = false
    if (focus) stage.querySelector('h3').focus()
  }

  const showNext = (focus) => {
    const current = answers.findIndex((answer) => !answer)
    if (current < 0) { showResult(focus); return }
    share.hidden = true
    stage.innerHTML = roundView(answers, current)
    if (focus) stage.querySelector('h3').focus()
    stage.querySelectorAll('[data-answer]').forEach((button) => button.addEventListener('click', () => answer(current, button.dataset.answer)))
  }

  const answer = (current, kind) => {
    answers[current] = kind
    writeParam('quiz', writeAnswers(answers))
    stage.innerHTML = roundView(answers, current)
    stage.querySelector('.wf-quiz-answer').innerHTML = answerView(answers, current)
    const next = stage.querySelector('[data-next]')
    next.addEventListener('click', () => showNext(true))
    next.focus()
  }

  card.querySelector('[data-quiz-restart]').addEventListener('click', () => {
    answers = parseAnswers('')
    writeParam('quiz', '')
    showNext(true)
  })
  wireShare(share, () => quizCard(answers), () => 'deadlock-falle-oder-fakt', () => shareUrl('quiz', writeAnswers(answers), 'quiz'))
  showNext(false)
}

function wireChecklist() {
  const card = byId('checkliste')
  const boxes = [...card.querySelectorAll('[data-check]')]
  const read = () => boxes.map((box) => box.checked)
  parseChecks(readParam('check')).forEach((done, i) => { boxes[i].checked = done })
  boxes.forEach((box) => box.addEventListener('change', () => {
    writeParam('check', read().some(Boolean) ? writeChecks(read()) : '')
  }))
  wireShare(card, () => checkCard(read()), () => 'deadlock-winrate-checkliste', () => shareUrl('check', writeChecks(read()), 'checkliste'))
  card.querySelector('[data-print]').addEventListener('click', () => {
    document.documentElement.classList.add('wf-print-check')
    window.print()
  })
  window.addEventListener('afterprint', () => document.documentElement.classList.remove('wf-print-check'))
}

document.querySelectorAll('[data-fill]').forEach((node) => { node.textContent = FILL[node.dataset.fill] })
drawPriceChart()
drawPlaceboChart()
drawAgreementChart()
drawNovaChart()
drawExampleChart()
wireTableToggles('bl')
wireLeakToggle()
wireQuiz()
wireChecklist()

keepTooltipsVisible('.wf-scroll')
