import { FAKTEN, HELDEN, STIL, UEBUNG, VERSIONEN, VOR_DEM_FENSTER } from './data.js'
import { FILL, d1, d2, n0, s1, versionKurz, versionLang } from './fill.js'
import {
  GOLD, TEAL, svgEl, escapeHtml, buildTable, wireTableToggles, createCharts,
} from '../../src/charts.js'
import { keepTooltipsVisible } from '../deadlock-item-ki-2026/scroll-tooltips.js'
import { wireShare } from '../../src/share-card.js'

const charts = createCharts({ prefix: 'bl', tooltipMinTop: 150 })
const { renderBars, renderGroupedBars, renderDualLine, chartFrame, attachTooltip, legend } = charts
const q = (sel) => document.querySelector(sel)
const bySlug = new Map(HELDEN.map((h) => [h.slug, h]))
const chartHost = (name) => q(`[data-chart="${name}"]`)

const text = (svg, x, y, value, className, anchor = 'middle') => {
  const node = svgEl('text', { x, y, 'text-anchor': anchor, class: className })
  node.textContent = value
  svg.appendChild(node)
}

const hitRect = (svg, idx, x, y, width, height) => {
  const rect = svgEl('rect', { x, y, width, height, fill: 'none', 'pointer-events': 'all', class: 'bl-hit' })
  rect.dataset.idx = String(idx)
  svg.appendChild(rect)
}

const mark = (svg, idx, name, attrs) => {
  const node = svgEl(name, { class: 'bl-mark', ...attrs })
  node.dataset.idx = String(idx)
  svg.appendChild(node)
}

document.querySelectorAll('[data-fill]').forEach((el) => {
  const value = FILL[el.dataset.fill]
  if (value !== undefined) el.textContent = value
})

function wireLadder() {
  const buttons = document.querySelectorAll('#leiter-toggle button')
  buttons.forEach((button) => button.addEventListener('click', () => {
    buttons.forEach((other) => {
      other.classList.toggle('is-active', other === button)
      other.setAttribute('aria-pressed', String(other === button))
    })
    document.querySelectorAll('[data-leiter]').forEach((el) => { el.hidden = el.dataset.leiter !== button.dataset.mode })
  }))
}

function renderHeroes(selected) {
  const host = chartHost('helden')
  host.replaceChildren()
  const rowHeight = 23
  const f = chartFrame(host, {
    height: HELDEN.length * rowHeight + 62, padL: 134, padR: 58, padT: 30, padB: 32,
    ariaLabel: 'Geschätzte Stärke aller 44 Helden mit Unsicherheit, experimentell. Baba liegt vorn, Grey Talon hinten. Alle Werte stehen in der Tabelle darunter.',
  })
  const lo = -8
  const hi = 10
  const x = (value) => f.padL + ((value - lo) / (hi - lo)) * f.plotW
  for (let tick = lo; tick <= hi; tick += 2) {
    f.svg.appendChild(svgEl('line', {
      x1: x(tick), x2: x(tick), y1: f.padT, y2: f.padT + f.plotH, class: tick === 0 ? 'hs-zero' : 'bl-grid-line',
    }))
    const label = tick === 0 ? '0' : s1(tick).replace(',0', '')
    text(f.svg, x(tick), 18, label, 'bl-axis-label')
    text(f.svg, x(tick), f.H - 10, label, 'bl-axis-label')
  }
  HELDEN.forEach((h, i) => {
    const y = f.padT + rowHeight * (i + 0.5)
    const held = h.slug === selected
    text(f.svg, f.padL - 12, y + 4.5, h.name, `hs-row-name${held ? ' is-held' : ''}`, 'end')
    mark(f.svg, i, 'line', {
      x1: x(h.staerkeIv[0]), x2: x(h.staerkeIv[1]), y1: y, y2: y, stroke: GOLD, 'stroke-width': held ? 5 : 3, 'stroke-opacity': held ? 0.8 : 0.42, 'stroke-linecap': 'round',
    })
    mark(f.svg, i, 'circle', { cx: x(h.staerke), cy: y, r: held ? 6.5 : 4.6, fill: GOLD })
    text(f.svg, f.W - 8, y + 4.5, s1(h.staerke), 'bl-value-label', 'end')
    hitRect(f.svg, i, 0, y - rowHeight / 2, f.W, rowHeight)
  })
  attachTooltip(host, f.svg, HELDEN.map((h) => ({
    key: escapeHtml(h.name),
    tip: [
      ['Geschätzte Stärke', `${s1(h.staerke)} (${s1(h.staerkeIv[0])} bis ${s1(h.staerkeIv[1])})`],
      ['Geschätzter Platz', `${n0(h.platz)} (${n0(h.platzIv[0])} bis ${n0(h.platzIv[1])})`],
      ['Rohe Winrate', `${d1(h.winrate)} %, Platz ${n0(h.platzRoh)}`],
    ],
  })))
}

const COLUMNS = [
  { title: 'Held', sort: (h) => h.name, cell: (h) => escapeHtml(h.name) },
  { title: 'Einsätze', sort: (h) => h.spiele, down: true, cell: (h) => n0(h.spiele) },
  { title: 'Rohe Winrate', sort: (h) => h.winrate, down: true, cell: (h) => `${d1(h.winrate)} %<small>${d1(h.winrateIv[0])} bis ${d1(h.winrateIv[1])}</small>` },
  { title: 'Platz roh', sort: (h) => h.platzRoh, cell: (h) => n0(h.platzRoh) },
  { title: 'Geschätzte Stärke, experimentell', sort: (h) => h.staerke, down: true, cell: (h) => `${s1(h.staerke)}<small>${s1(h.staerkeIv[0])} bis ${s1(h.staerkeIv[1])}</small>` },
  { title: 'Geschätzter Platz', sort: (h) => h.platz, cell: (h) => `${n0(h.platz)}<small>plausibel ${n0(h.platzIv[0])} bis ${n0(h.platzIv[1])}</small>` },
  { title: 'Übungslücke in Punkten', sort: (h) => h.luecke, down: true, cell: (h) => d1(h.luecke) },
  { title: '0 auf 20 Spiele, in Punkten', sort: (h) => h.uebung20, down: true, cell: (h) => s1(h.uebung20) },
]

function heroTable() {
  const wrap = q('[data-table="helden"]')
  const state = { column: 5, descending: false, selected: '' }
  const table = document.createElement('table')
  const head = table.createTHead().insertRow()
  const body = table.createTBody()
  const draw = () => {
    const { sort } = COLUMNS[state.column]
    const factor = state.descending ? -1 : 1
    const compare = (a, b) => (typeof sort(a) === 'string' ? sort(a).localeCompare(sort(b), 'de') : sort(a) - sort(b))
    const rows = HELDEN.toSorted((a, b) => factor * compare(a, b))
    body.innerHTML = rows.map((h) => `<tr${h.slug === state.selected ? ' class="is-held"' : ''}>${COLUMNS.map((c) => `<td>${c.cell(h)}</td>`).join('')}</tr>`).join('')
    Array.from(head.cells).forEach((cell, i) => {
      if (i === state.column) cell.setAttribute('aria-sort', state.descending ? 'descending' : 'ascending')
      else cell.removeAttribute('aria-sort')
    })
  }
  COLUMNS.forEach((column, i) => {
    const cell = document.createElement('th')
    cell.scope = 'col'
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'hs-sort'
    button.textContent = column.title
    button.addEventListener('click', () => {
      state.descending = state.column === i ? !state.descending : Boolean(column.down)
      state.column = i
      draw()
    })
    cell.append(button)
    head.append(cell)
  })
  wrap.replaceChildren(table)
  return (slug) => {
    state.selected = slug
    draw()
  }
}

function heroCard(onSelect) {
  const root = q('#heldenkarte')
  const select = q('#held-wahl')
  const requested = new URLSearchParams(window.location.search).get('held')
  let current = bySlug.get(requested) || bySlug.get('warden')
  const show = () => {
    select.value = current.slug
    root.querySelectorAll('[data-held]').forEach((el) => {
      el.dataset.fill = `${current.slug}-${el.dataset.held}`
      el.textContent = FILL[el.dataset.fill]
    })
    onSelect(current.slug)
  }
  const pageUrl = () => {
    const url = new URL(window.location.href)
    url.search = ''
    url.searchParams.set('held', current.slug)
    url.hash = 'heldenkarte'
    return url
  }
  select.addEventListener('change', () => {
    current = bySlug.get(select.value)
    window.history.replaceState(null, '', pageUrl())
    show()
  })
  show()
  const count = FAKTEN.helden.wert
  const placeShare = (place) => (count + 1 - place) / count
  const getCard = () => ({
    eyebrow: 'Helden-Stärke, nachgerechnet (experimentell)',
    title: current.name,
    rows: [
      { label: 'Rohe Winrate', value: `${d1(current.winrate)} %`, share: 0 },
      { label: 'Platz nach roher Winrate', value: `${n0(current.platzRoh)} von ${n0(count)}`, share: placeShare(current.platzRoh) },
      { label: 'Geschätzte Stärke in Prozentpunkten', value: `${s1(current.staerke)} (${s1(current.staerkeIv[0])} bis ${s1(current.staerkeIv[1])})`, share: 0 },
      { label: 'Geschätzter Platz', value: `${n0(current.platz)} (plausibel ${n0(current.platzIv[0])} bis ${n0(current.platzIv[1])})`, share: placeShare(current.platz) },
      { label: 'Übungslücke in Prozentpunkten', value: d1(current.luecke), share: 0 },
    ],
    note: 'Experimentell, eigene Prüfung nicht bestanden. Abstände unter rund 1 Punkt sind keine Rangfolge. Matches mit Rangschnitt ab Phantom 3, Mitte September bis Ende November 2026.',
  })
  wireShare(root, getCard, () => `deadlock-helden-staerke-${current.slug}`, () => pageUrl().href)
}

function renderPractice() {
  renderDualLine(chartHost('uebung'), UEBUNG.map((r) => ({
    key: `${n0(r.spiele)} frühere Spiele`,
    label: n0(r.spiele),
    a: r.baba,
    b: r.paige,
    tip: [['Baba', s1(r.baba), GOLD], ['Paige', s1(r.paige), TEAL]],
  })), {
    height: 290, nameA: 'Baba', nameB: 'Paige',
    ariaLabel: `Übungskurve von Baba und Paige. Baba steigt bis 20 frühere Spiele um ${FILL['baba-uebung20']} Punkte, Paige um ${FILL['paige-uebung20']}.`,
  })
  const last = Array.from(chartHost('uebung').querySelectorAll('.bl-axis-label')).find((el) => el.textContent === n0(UEBUNG.at(-1).spiele))
  last?.setAttribute('text-anchor', 'end')
  buildTable('uebung', ['Frühere Spiele', 'Baba', 'Deadman Danny', 'Solomon', 'Paige', 'Schnitt aller Helden'],
    UEBUNG.map((r) => [n0(r.spiele), ...[r.baba, r.danny, r.solomon, r.paige, r.schnitt].map(s1)]))
}

function drawHistoryLine(f, hero, color, x, y, shift) {
  let path = ''
  hero.verlauf.forEach((value, i) => {
    if (value === null) return
    path += `${path ? 'L' : 'M'}${(x(i) + shift).toFixed(1)} ${y(value).toFixed(1)} `
  })
  f.svg.appendChild(svgEl('path', { d: path, fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round' }))
  hero.verlauf.forEach((value, i) => {
    if (value === null) return
    const error = hero.verlaufFehler[i]
    const cx = x(i) + shift
    f.svg.appendChild(svgEl('line', { x1: cx, x2: cx, y1: y(value - error), y2: y(value + error), stroke: color, 'stroke-opacity': 0.6, 'stroke-width': 1.4 }))
    mark(f.svg, i, 'circle', { cx, cy: y(value), r: 5, fill: VERSIONEN[i].kurz ? '#0d0d0c' : color, stroke: color, 'stroke-width': 2 })
  })
}

function renderHistory(heroes) {
  const host = chartHost('verlauf')
  host.replaceChildren()
  host.parentElement.querySelectorAll('.bl-legend').forEach((el) => el.remove())
  const edges = heroes.flatMap((h) => h.verlauf.flatMap((value, i) => (value === null ? [] : [value - h.verlaufFehler[i], value + h.verlaufFehler[i]])))
  const lo = Math.min(-4, Math.floor(Math.min(...edges) / 2) * 2)
  const hi = Math.max(4, Math.ceil(Math.max(...edges) / 2) * 2)
  const f = chartFrame(host, {
    height: 320, padB: 34,
    ariaLabel: `Geschätzte Stärke nach Spielversion für ${heroes.map((h) => h.name).join(' und ')}, experimentell. Die Werte stehen in der Tabelle darunter.`,
  })
  const slot = f.plotW / VERSIONEN.length
  const x = (i) => f.padL + slot * (i + 0.5)
  const y = (value) => f.padT + ((hi - value) / (hi - lo)) * f.plotH
  for (let tick = lo; tick <= hi; tick += 2) {
    f.svg.appendChild(svgEl('line', { x1: f.padL, x2: f.W - f.padR, y1: y(tick), y2: y(tick), class: tick === 0 ? 'hs-zero' : 'bl-grid-line' }))
    text(f.svg, f.padL - 8, y(tick) + 4, tick === 0 ? '0' : s1(tick).replace(',0', ''), 'bl-axis-label', 'end')
  }
  const shift = heroes.length > 1 ? 4 : 0
  heroes.forEach((hero, i) => drawHistoryLine(f, hero, i ? TEAL : GOLD, x, y, i ? shift : -shift))
  VERSIONEN.forEach((version, i) => {
    text(f.svg, x(i), f.H - 10, versionKurz(version, i), 'bl-axis-label')
    hitRect(f.svg, i, f.padL + slot * i, f.padT, slot, f.plotH)
  })
  const cell = (hero, i) => (hero.verlauf[i] === null ? 'nicht in den Daten' : `${s1(hero.verlauf[i])} (Fehler ${d1(hero.verlaufFehler[i])})`)
  attachTooltip(host, f.svg, VERSIONEN.map((version, i) => ({
    key: `ab ${versionLang(version)}`,
    tip: [...heroes.map((h, k) => [escapeHtml(h.name), cell(h, i), k ? TEAL : GOLD]), ['Matches in der Version', n0(version.matches)]],
  })))
  if (heroes.length > 1) legend(host, heroes.map((h, i) => [escapeHtml(h.name), i ? TEAL : GOLD]))
  buildTable('verlauf', ['Version ab', 'Matches', ...heroes.map((h) => escapeHtml(h.name))],
    VERSIONEN.map((version, i) => [versionLang(version), n0(version.matches), ...heroes.map((h) => cell(h, i))]))
}

function wireHistory() {
  const first = q('#verlauf-a')
  const second = q('#verlauf-b')
  const draw = () => renderHistory([...new Set([first.value, second.value])].filter(Boolean).map((slug) => bySlug.get(slug)))
  first.addEventListener('change', draw)
  second.addEventListener('change', draw)
  draw()
}

function renderStyle() {
  renderGroupedBars(chartHost('stil'), STIL.map((s) => ({
    key: s.bereich,
    label: s.bereich,
    a: s.wiederholbar,
    b: s.rang,
    tip: [['Wiederholbarkeit', d2(s.wiederholbar), GOLD], ['Zusammenhang mit dem Rang', d2(s.rang), TEAL]],
  })), {
    height: 270, nameA: 'Wiederholbarkeit (gerade und ungerade Spiele)', nameB: 'Zusammenhang mit dem Rang',
    ariaLabel: `Wiederholbarkeit und Rangzusammenhang der vier Stilwerte und aller vier zusammen. Farming wiederholt sich mit ${FILL['stil-farming-wieder']} und hängt mit ${FILL['stil-farming-rang']} kaum mit dem Rang zusammen.`,
  })
  const range = (iv) => `${d2(iv[0])} bis ${d2(iv[1])}`
  buildTable('stil', ['Bereich', 'Wiederholbarkeit', 'Unsicherheit', 'Zusammenhang mit dem Rang', 'Unsicherheit'],
    STIL.map((s) => [s.bereich, d2(s.wiederholbar), range(s.wiederholbarIv), d2(s.rang), range(s.rangIv)]))
}

function renderVersions() {
  renderBars(chartHost('versionen'), VERSIONEN.map((version, i) => ({
    key: `ab ${versionLang(version)}`,
    label: versionKurz(version, i),
    value: version.matches,
    dim: version.kurz,
    tip: [['Matches', n0(version.matches)]],
  })), { height: 250, ariaLabel: 'Trainingsmatches pro Spielversion von Mitte September bis Ende November 2026' })
  buildTable('versionen', ['Version ab', 'Matches'], [
    ['vor dem 16. September', n0(VOR_DEM_FENSTER)],
    ...VERSIONEN.map((version) => [versionLang(version), n0(version.matches)]),
  ])
}

const updateTable = heroTable()
wireLadder()
heroCard((slug) => {
  renderHeroes(slug)
  updateTable(slug)
})
renderPractice()
wireHistory()
renderStyle()
renderVersions()
wireTableToggles('bl')

document.querySelectorAll('.bl-chart rect.bl-hit').forEach((rect) => {
  rect.setAttribute('fill', 'none')
  rect.setAttribute('pointer-events', 'all')
})

keepTooltipsVisible('.hs-scroll')
