import { COUNTED, FRAGEN, GAP, LOOKAHEAD, MATCHES } from './data.js'
import { FILL, STAGES, d1, n0, share } from './fill.js'
import { GOLD, TEAL, buildTable, createCharts, svgEl, wireTableToggles } from '../../src/charts.js'
import { keepTooltipsVisible } from '../deadlock-item-ki-2026/scroll-tooltips.js'
import { wireShare } from '../../src/share-card.js'

const { renderBars, renderGroupedBars, renderHBars } = createCharts({ prefix: 'bl', tooltipMinTop: 150 })
const host = (name) => document.querySelector(`[data-chart="${name}"]`)
const percent = (value) => `${d1(value)} %`
const counted = (id) => `${percent(share(id))} (${n0(COUNTED[id].hits)} von ${n0(COUNTED[id].total)})`

const addBarLabels = (chart, valuesPerSlot) => {
  const svg = chart.querySelector('svg')
  const pairs = valuesPerSlot[0].length === 2
  valuesPerSlot.flat().forEach((value, i) => {
    const [, x, bottom, corner, radius, inner] = svg.querySelectorAll('.bl-mark')[i].getAttribute('d')
      .match(/^M([\d.]+) ([\d.]+) V([\d.]+) a([\d.]+) [\d.]+ 0 0 1 [\d.]+ [-\d.]+ h([\d.]+)/).map(Number)
    const width = inner + 2 * radius
    const left = pairs && i % 2 === 0
    const label = svgEl('text', {
      x: pairs ? (left ? x + width - 3 : x + 3) : x + width / 2,
      y: Math.min(bottom, corner - radius) - 6,
      'text-anchor': pairs ? (left ? 'end' : 'start') : 'middle',
      class: 'bl-value-label',
    })
    label.textContent = d1(value)
    svg.append(label)
  })
}

const grouped = (name, rows, options) => {
  renderGroupedBars(host(name), rows.map((row) => ({
    ...row,
    tip: [[options.nameA, percent(row.a), GOLD], [options.nameB, percent(row.b), TEAL], ...(row.extra || [])],
  })), { height: 280, padT: 26, ...options })
  addBarLabels(host(name), rows.map(({ a, b }) => [a, b]))
}

const drawStages = (name, scope, ariaLabel) => {
  const rows = STAGES.map((stage) => ({
    key: stage.name,
    label: stage.name,
    screen: `real_${scope}${stage.key}_kill_screen`,
    strict: `real_${scope}${stage.key}_killer_vis`,
  }))
  grouped(name, rows.map((row) => ({ key: row.key, label: row.label, a: share(row.screen), b: share(row.strict) })), {
    nameA: 'Kill im Bild', nameB: 'Killer oder Zeuge im Bild', ariaLabel,
  })
  buildTable(name, ['Stufe', 'Kill im Bild', 'Killer oder Zeuge im Bild'], rows.map((row) => [row.key, counted(row.screen), counted(row.strict)]))
}

const drawMatches = () => {
  const ofKills = (row, field) => (100 * row[field]) / row.kills
  grouped('einzeln', MATCHES.map((row) => ({
    key: `Match ${row.match}, ${row.rang}${row.training ? ', Trainingsmatch' : ''}`,
    label: `${row.match}${row.training ? ' (T)' : ''}`,
    a: ofKills(row, 'vorschau'),
    b: ofKills(row, 'alt'),
    extra: [['Nur Modell', percent(ofKills(row, 'modell'))], ['Kills', n0(row.kills)]],
  })), {
    nameA: 'Modell + 1,5 s Vorschau', nameB: 'Alte Regeln',
    ariaLabel: 'Kills im Bild je Testmatch, alte Regeln gegen Modell mit Vorschau',
  })
  const cell = (row, field) => `${percent(ofKills(row, field))} (${n0(row[field])})`
  buildTable('einzeln', ['Match', 'Rang', 'Im Training?', 'Kills', 'Alte Regeln', 'Modell', 'Modell + 1,5 s'],
    MATCHES.map((row) => [row.match, row.rang, row.training ? 'ja' : 'nein', n0(row.kills), cell(row, 'alt'), cell(row, 'modell'), cell(row, 'vorschau')]))
}

const drawMeasures = () => {
  const measures = [
    ['same_fight', 'Am richtigen Kampf', 'Kill muss nicht sichtbar sein'],
    ['kill_screen', 'Kill im Bild', 'auch durch die Augen des Opfers'],
    ['preroll_15s', 'Schon vorher da', '1,5 Sekunden vor dem Kill'],
    ['killer_vis', 'Killer oder Zeuge', 'ohne die Sicht des Opfers'],
    ['direct', 'Direkt dran', 'Kamera bei Killer oder Opfer'],
  ]
  renderHBars(host('massstab'), measures.map(([id, name, sub]) => {
    const value = share(`real_m15_${id}`)
    return { name, sub, value, display: percent(value) }
  }), { maxValue: 100, ariaLabel: 'Fünf Maßstäbe für das Modell mit Vorschau' })
  buildTable('massstab', ['Maßstab', ...STAGES.map((stage) => stage.name)],
    measures.map(([id, name]) => [name, ...STAGES.map((stage) => percent(share(`real_${stage.key}_${id}`)))]))
}

const drawLookahead = () => {
  const rows = LOOKAHEAD.map(({ sekunden, wert }) => ({
    key: `${String(sekunden).replace('.', ',')} s Vorschau`,
    label: `${String(sekunden).replace('.', ',')} s`,
    value: wert,
    tip: [['Kills im Bild, Simulator', percent(wert)]],
  }))
  renderBars(host('laenge'), rows, { height: 250, padT: 26, valueOnMax: false, ariaLabel: 'Simulator: Kills im Bild nach Länge der Vorschau' })
  addBarLabels(host('laenge'), rows.map((row) => [row.value]))
  buildTable('laenge', ['Vorschau', 'Kills im Bild (Simulator)'], rows.map((row) => [row.label, percent(row.value)]))
}

const drawGap = () => {
  grouped('abstand', GAP.map((row) => ({ key: row.name, label: row.name, a: row.echt, b: row.simulator })), {
    nameA: 'Echter Regie-Code', nameB: 'Simulator', ariaLabel: 'Simulator und echter Code auf denselben Matches',
  })
  buildTable('abstand', ['Messung', 'Echter Regie-Code', 'Simulator'], GAP.map((row) => [row.name, percent(row.echt), percent(row.simulator)]))
}

const drawQuestions = () => {
  renderHBars(host('fragen'), FRAGEN.zeilen.map(({ name, anzahl }) => ({ name, value: anzahl })), { ariaLabel: 'Häufigste Fragen im Modell' })
  buildTable('fragen', ['Messwert', 'Fragen', 'Anteil an allen Fragen'],
    FRAGEN.zeilen.map(({ name, anzahl }) => [name, n0(anzahl), percent((100 * anzahl) / FRAGEN.gesamt)]))
}

const KILL_AT = 70
const CUTS = {
  alt: { at: 78.5, target: 'opfer' },
  modell: { at: 61.5, target: 'opfer' },
  vorschau: { at: 46.5, target: 'killer' },
}
const NAMES = { farmer: 'Farmer', opfer: 'Opfer', killer: 'Killer' }
const VERDICTS = {
  farmer: 'Kill verpasst.',
  opfer: 'Kill im Bild, aber nur durch die Augen des Opfers. Die strenge Messung zählt das nicht.',
  killer: 'Kill im Bild, auch nach der strengen Messung.',
}
const TITLES = {
  alt: `Alte Regeln: ${FILL['bild-alt']} % im Bild`,
  modell: `Modell: ${FILL['bild-modell']} % im Bild`,
  vorschau: `Modell + 1,5 s: ${FILL['bild-vorschau']} % im Bild`,
}

const cameraTarget = (stage, time) => (time >= CUTS[stage].at ? CUTS[stage].target : 'farmer')

const describe = (stage, time) => {
  const dative = `dem ${NAMES[cameraTarget(stage, time)]}`
  if (time < 55) return `Noch ist es ruhig. Die Kamera folgt ${dative}.`
  if (time < KILL_AT) return `Der Kampf läuft. Die Kamera folgt ${dative}.`
  const verdict = VERDICTS[cameraTarget(stage, KILL_AT)]
  if (time < KILL_AT + 3) return `Der Kill passiert. Die Kamera folgt ${dative}: ${verdict}`
  return `Der Kill ist vorbei. Die Kamera folgt ${dative}. Ergebnis: ${verdict}`
}

const setupPlayer = () => {
  const root = document.querySelector('#regie-player')
  const part = (name) => root.querySelector(`[data-k="${name}"]`)
  const slider = root.querySelector('#regie-zeit')
  const play = root.querySelector('#regie-play')
  const status = root.querySelector('#regie-status')
  const buttons = [...root.querySelectorAll('[data-stufe]')]
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)')
  const wanted = new URLSearchParams(window.location.search).get('stufe')
  let stage = Object.hasOwn(CUTS, wanted) ? wanted : 'vorschau'
  let timer = 0

  const drawScene = () => {
    const time = Number(slider.value)
    const killerX = 440 + 108 * Math.min(1, time / 55)
    const positions = { farmer: [130 + time * 0.28, 112], killer: [killerX, 112], opfer: [720, 112] }
    const place = (name, [x, y]) => part(name).setAttribute('transform', `translate(${x} ${y})`)
    Object.entries(positions).forEach(([name, position]) => place(name, position))
    place('kamera', positions[cameraTarget(stage, time)])
    part('schuss').setAttribute('x1', killerX + 14)
    part('schuss').style.visibility = time >= 55 && time < KILL_AT + 3 ? 'visible' : 'hidden'
    part('tot').style.visibility = time >= KILL_AT ? 'visible' : 'hidden'
    const x = 170 + time * 7.3
    part('zeiger').setAttribute('d', `M${x} 240 V350`)
    part('puffer').setAttribute('x', x)
    part('puffer').setAttribute('width', Math.max(0, Math.min(110, 900 - x)))
    part('puffer').style.visibility = stage === 'vorschau' ? 'visible' : 'hidden'
    const text = describe(stage, time)
    if (status.textContent !== text) status.textContent = text
    slider.style.setProperty('--zeit', String(time / Number(slider.max)))
    slider.setAttribute('aria-valuetext', `Zeitpunkt ${time} von ${slider.max}`)
  }

  const drawStage = () => {
    buttons.forEach((button) => {
      const active = button.dataset.stufe === stage
      button.classList.toggle('is-active', active)
      button.setAttribute('aria-pressed', String(active))
    })
    root.querySelectorAll('[data-spur]').forEach((track) => track.setAttribute('opacity', track.dataset.spur === stage ? '1' : '.45'))
    root.querySelectorAll('[data-zeile]').forEach((label) => label.setAttribute('fill', label.dataset.zeile === stage ? '#efd49d' : '#b5aea2'))
    root.querySelectorAll('[data-ergebnis]').forEach((row) => row.classList.toggle('is-active', row.dataset.ergebnis === stage))
    drawScene()
  }

  const stop = () => {
    window.clearInterval(timer)
    timer = 0
    play.textContent = 'Abspielen'
  }

  const start = () => {
    if (Number(slider.value) >= 100) slider.value = '0'
    const stops = [0, 48, 63, KILL_AT, 85, 100]
    const advance = () => {
      const now = Number(slider.value)
      slider.value = String(calm.matches ? stops.find((value) => value > now) ?? 100 : now + 1)
      drawScene()
      if (Number(slider.value) >= 100) stop()
    }
    play.textContent = 'Anhalten'
    timer = window.setInterval(advance, calm.matches ? 1800 : 70)
  }

  const shareUrl = () => {
    const url = new URL(window.location.href)
    url.search = ''
    url.searchParams.set('stufe', stage)
    url.hash = 'regie-player'
    return url
  }

  const card = () => ({
    eyebrow: 'Kamera-KI für Deadlock: Anteil der Kills im Bild',
    title: TITLES[stage],
    rows: STAGES.map(({ id, key, name }) => ({
      label: `${name} (Killer oder Zeuge: ${FILL[`zeuge-${id}`]} %)`,
      value: `${FILL[`bild-${id}`]} %`,
      share: share(`real_${key}_kill_screen`) / 100,
    })),
    note: `Offline an ${FILL.matches} aufgezeichneten Matches (${FILL.kills} Kills), ${FILL['matches-training']} davon aus dem Training. Regie-Code noch unveröffentlicht. Dezember 2026.`,
  })

  buttons.forEach((button) => button.addEventListener('click', () => {
    stage = button.dataset.stufe
    window.history.replaceState(null, '', shareUrl())
    drawStage()
  }))
  slider.addEventListener('input', () => { stop(); drawScene() })
  play.addEventListener('click', () => (timer ? stop() : start()))
  wireShare(root, card, () => `deadlock-kamera-ki-${stage}`, () => shareUrl().href)
  drawStage()
}

const setupBufferToggle = () => {
  const buttons = [...document.querySelectorAll('#puffer-toggle button')]
  buttons.forEach((button) => button.addEventListener('click', () => {
    buttons.forEach((other) => {
      other.classList.toggle('is-active', other === button)
      other.setAttribute('aria-pressed', String(other === button))
    })
    document.querySelectorAll('[data-puffer]').forEach((view) => { view.hidden = view.dataset.puffer !== button.dataset.view })
  }))
}

document.querySelectorAll('[data-fill]').forEach((element) => {
  const value = FILL[element.dataset.fill]
  if (value !== undefined) element.textContent = value
})
wireTableToggles('bl')
drawStages('stufen', '', 'Anteil der Kills im Bild in drei Stufen, zehn Matches')
drawStages('sauber', 'unseen_', 'Anteil der Kills im Bild in drei Stufen, nur unbekannte Matches')
drawMatches()
drawMeasures()
drawLookahead()
drawGap()
drawQuestions()
document.querySelectorAll('.bl-chart rect.bl-hit').forEach((rect) => {
  rect.setAttribute('fill', 'none')
  rect.setAttribute('pointer-events', 'all')
})
setupBufferToggle()
setupPlayer()

keepTooltipsVisible('.kk-scroll')
