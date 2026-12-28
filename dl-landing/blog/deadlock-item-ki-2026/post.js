import { createCharts, buildTable, wireTableToggles, escapeHtml, niceScale, svgEl, GOLD, TEAL } from '../../src/charts.js'
import { keepTooltipsVisible } from './scroll-tooltips.js'
import { wireShare } from '../../src/share-card.js'
import {
  COMPARE, PATCHED, BLIND, DECAY_RUNS, TRANSFER, RANKS, HEROES, POPULAR,
} from './data.js'
import { FILL, n0, d1, d2, signed, feel, percent, factor } from './fill.js'

export const METHODS = {
  count: ['Strichliste', 'Held und Spielphase'],
  countLast: ['Strichliste mit letztem Kauf', 'dazu das letzte Item'],
  first: ['Erstes Modell*', 'einfacheres Lernverfahren'],
  net: ['Neuronales Netz', 'liest Match und Item'],
}

const TRAINED = {
  high: 'Hohe Ränge',
  mixed: 'Alle Ränge gemischt',
  mid: 'Mittlere Ränge',
  low: 'Niedrige Ränge',
}

const SLOTS = { weapon: ['waffe', 'Waffe'], vitality: ['vitalitaet', 'Vitalität'], spirit: ['spirit', 'Spirit'] }
const TYPES = { active: ['aktiv', 'Aktiv'], passive: ['passiv', 'Passiv'] }
const PERIOD = '30. November bis 10. Dezember 2026'

const SORTS = {
  gespuer: {
    title: 'Hier hat die KI das beste Gespür', key: (row) => row.feel, direction: -1,
    value: (row) => feel(row.feel), share: (row) => row.feel,
    note: 'Gespür-Wert: Kaufmoment richtig erkannt in x von 100 Vergleichen, 50 = Münzwurf.',
  },
  schwach: {
    title: 'Hier tappt die KI im Dunkeln', key: (row) => row.feel, direction: 1,
    value: (row) => feel(row.feel), share: (row) => row.feel,
    note: 'Gespür-Wert: Kaufmoment richtig erkannt in x von 100 Vergleichen, 50 = Münzwurf.',
  },
  tipps: {
    title: 'Trotzdem unter den ersten fünf Tipps', key: (row) => row.top5, direction: -1,
    value: (row) => percent(row.top5), share: (row) => row.top5 / 100,
    note: 'Anteil der echten Käufe des Items, bei denen es unter den ersten fünf Tipps stand.',
  },
  kaeufe: {
    title: 'Die meistgekauften versteckten Items', key: (row) => row.buys, direction: -1,
    value: (row) => n0(row.buys), share: (row, rows) => row.buys / Math.max(...rows.map((other) => other.buys)),
    note: 'Echte Käufe im Zeitraum. Sagt nichts über die Stärke eines Items.',
  },
  schwankung: {
    title: 'Hier würfelt das Training am meisten', key: (row) => row.noise, direction: -1,
    value: (row) => `${d1(row.noise)} Punkte`, share: (row, rows) => row.noise / Math.max(...rows.map((other) => other.noise)),
    note: 'Typische Änderung des Gespür-Werts, wenn nur der Zufallsstart des Trainings wechselt.',
  },
}

export const heroSlug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

export const heroCard = (row) => ({
  eyebrow: `Eigenheit: ${row.signature.item}, ${factor(row.signature.factor)}-mal so großer Anteil wie bei den anderen`,
  title: `${row.hero}: die Top 5 Käufe`,
  rows: row.top.map((entry) => ({ label: entry.item, value: percent(entry.share), share: entry.share / row.top[0].share })),
  note: `Anteil an ${n0(row.buys)} Käufen des Helden, hohe Ränge ab Phantom 3, ${PERIOD}. Zeigt, was gekauft wurde, nicht, was gut ist.`,
})

export const boardRows = ({ regal, typ, sort }) => {
  const { key, direction } = SORTS[sort]
  return BLIND
    .filter((row) => (!regal || SLOTS[row.slot][0] === regal) && (!typ || TYPES[row.type][0] === typ))
    .sort((a, b) => direction * (key(a) - key(b)))
}

const filterName = ({ regal, typ }) => [
  Object.values(SLOTS).find(([slug]) => slug === regal)?.[1],
  Object.values(TYPES).find(([slug]) => slug === typ)?.[1],
].filter(Boolean).join(', ')

export const boardCard = (view) => {
  const rows = boardRows(view)
  const sort = SORTS[view.sort]
  const filter = filterName(view)
  return {
    eyebrow: `Items, die die KI nie gesehen hat${filter ? ` (${filter})` : ''}`,
    title: sort.title,
    rows: rows.slice(0, 5).map((row) => ({ label: row.item, value: sort.value(row), share: sort.share(row, rows) })),
    note: `${sort.note} Vortest, hohe Ränge ab Phantom 3, ${PERIOD}.`,
  }
}

const query = (selector, root = document) => root.querySelector(selector)
const queryAll = (selector, root = document) => [...root.querySelectorAll(selector)]
const chart = (name) => query(`[data-chart="${name}"]`)

const pageUrl = (entries, anchor) => {
  const url = new URL(window.location.pathname, window.location.origin)
  Object.entries(entries).forEach(([key, value]) => { if (value) url.searchParams.set(key, value) })
  url.hash = anchor
  return url.toString()
}

const mirror = (entries) => {
  const url = new URL(window.location.href)
  Object.entries(entries).forEach(([key, value]) => {
    if (value) url.searchParams.set(key, value)
    else url.searchParams.delete(key)
  })
  window.history.replaceState(window.history.state, '', url)
}

const setupToggle = (group) => {
  const scope = group.closest('.br-card, .bl-figure')
  const buttons = queryAll('button', group)
  buttons.forEach((button) => button.addEventListener('click', () => {
    buttons.forEach((other) => {
      other.classList.toggle('is-active', other === button)
      other.setAttribute('aria-pressed', String(other === button))
    })
    queryAll('[data-view]', scope).forEach((view) => { view.hidden = view.dataset.view !== button.dataset.viewTarget })
  }))
}

const drawCoinLine = (host, max, height) => {
  const svg = query('svg', host)
  const top = 20
  const bottom = height - 30
  const y = bottom - (50 / max) * (bottom - top)
  svg.append(svgEl('line', { x1: 44, x2: 750, y1: y, y2: y, class: 'sit-coin' }))
  const label = svgEl('text', { x: 748, y: y - 7, 'text-anchor': 'end', class: 'sit-coin-label' })
  label.textContent = '50: Münzwurf'
  svg.append(label)
}

const drawCompare = (charts) => {
  charts.renderHBars(chart('compare'), COMPARE.map((row) => ({
    name: METHODS[row.id][0], sub: METHODS[row.id][1], value: row.top5, display: percent(row.top5),
    color: row.id === 'net' ? TEAL : GOLD,
  })), { maxValue: 100, ariaLabel: 'Anteil der Käufe unter den ersten fünf Antworten' })
  buildTable('compare', ['Methode', 'Unter den ersten fünf'], COMPARE.map((row) => [METHODS[row.id][0], percent(row.top5)]))
}

const drawPatched = (charts) => {
  const names = ['Unverändert', 'Frisch geändert']
  charts.renderGroupedBars(chart('patched'), PATCHED.map((row) => ({
    key: METHODS[row.id][0], label: row.id === 'countLast' ? 'plus letzter Kauf' : METHODS[row.id][0], a: row.stable, b: row.changed,
    tip: [[names[0], percent(row.stable), GOLD], [names[1], percent(row.changed), TEAL]],
  })), { nameA: names[0], nameB: names[1], ariaLabel: 'Unveränderte und frisch geänderte Items bei vier Methoden, Werte in der Tabelle' })
  buildTable('patched', ['Methode', ...names], PATCHED.map((row) => [METHODS[row.id][0], percent(row.stable), percent(row.changed)]))
}

const drawDecay = (charts) => {
  const names = ['Ohne Live-Werte', 'Mit Live-Werten']
  const height = 280
  const rows = DECAY_RUNS.map((row) => ({
    key: `Trainingspaar ${row.run}`, label: `Paar ${row.run}: ${signed(1)(row.diffPp)}`,
    a: row.withoutLive * 100, b: row.withLive * 100,
    tip: [[names[0], d2(row.withoutLive * 100), GOLD], [names[1], d2(row.withLive * 100), TEAL]],
  }))
  charts.renderGroupedBars(chart('decay'), rows, {
    height, nameA: names[0], nameB: names[1],
    ariaLabel: 'Gespür-Wert für Decay in drei Trainingspaaren mit und ohne Live-Werte, Werte in der Tabelle',
  })
  drawCoinLine(chart('decay'), niceScale(Math.max(...rows.flatMap((row) => [row.a, row.b]))).max, height)
  buildTable('decay', ['Trainingspaar', ...names, 'Unterschied in Punkten'], DECAY_RUNS.map((row) => [
    `Paar ${row.run}`, d2(row.withoutLive * 100), d2(row.withLive * 100), signed(2)(row.diffPp),
  ]))
}

const drawTransfer = (charts) => {
  const matching = { low: 'low', high: 'high' }
  ;['low', 'high'].forEach((test) => {
    charts.renderHBars(chart(`transfer-${test}`), [...TRANSFER].sort((a, b) => b[test] - a[test]).map((row) => ({
      name: TRAINED[row.id], sub: 'im Training', value: row[test], display: percent(row[test]),
      color: row.id === matching[test] ? TEAL : GOLD,
    })), { maxValue: 60, ariaLabel: `Erster Tipp richtig in ${test === 'low' ? 'niedrigen' : 'hohen'} Rängen` })
  })
  buildTable('transfer', ['Trainiert mit', 'Getestet: niedrige Ränge', 'Getestet: hohe Ränge'],
    TRANSFER.map((row) => [TRAINED[row.id], percent(row.low), percent(row.high)]))
}

const drawRanks = (charts) => {
  charts.renderBars(chart('ranks'), RANKS.map((row) => ({
    key: row.rank, label: row.rank, value: Math.round(row.top1 * 10) / 10,
    tip: [['Erster Tipp richtig', percent(row.top1)], ['Käufe im Vortest', n0(row.buys)]],
  })), { padL: 32, ariaLabel: 'Erster Tipp richtig nach Rang, Werte in der Tabelle' })
  buildTable('ranks', ['Rang', 'Erster Tipp richtig', 'Käufe'], RANKS.map((row) => [row.rank, percent(row.top1), n0(row.buys)]))
}

const drawPopular = (charts) => {
  charts.renderHBars(chart('popular'), POPULAR.map((row) => ({
    name: escapeHtml(row.item), sub: `${n0(row.cost)} Souls`, value: row.share, display: percent(row.share),
  })), { ariaLabel: 'Anteil an allen Käufen' })
  buildTable('popular', ['Item', 'Preis in Souls', 'Käufe', 'Anteil'], POPULAR.map((row) => [
    escapeHtml(row.item), n0(row.cost), n0(row.buys), percent(row.share),
  ]))
}

const boardRow = (row) => `<tr>
  <th scope="row">${escapeHtml(row.item)}<small>${SLOTS[row.slot][1]}, ${TYPES[row.type][1].toLowerCase()}, ${n0(row.cost)} Souls</small></th>
  <td><span class="sit-meter${row.feel < 0.5 ? ' sit-meter--low' : ''}" aria-hidden="true"><i style="width:${(row.feel * 100).toFixed(1)}%"></i></span>${feel(row.feel)}</td>
  <td>${percent(row.top5)}</td><td>${n0(row.buys)}</td><td>${d1(row.noise)}</td></tr>`

const setupBoard = (params) => {
  const root = query('#blind-board')
  const selects = queryAll('[data-board]', root)
  const more = query('[data-board-more]', root)
  let open = false
  selects.forEach((select) => {
    const wanted = params.get(select.dataset.board)
    if ([...select.options].some((option) => option.value === wanted)) select.value = wanted
  })
  const view = () => Object.fromEntries(selects.map((select) => [select.dataset.board, select.value]))
  const shared = () => {
    const { sort, ...rest } = view()
    return { ...rest, sort: sort === 'gespuer' ? '' : sort }
  }
  const render = () => {
    const rows = boardRows(view())
    const shown = open ? rows : rows.slice(0, 10)
    query('[data-board-rows]', root).innerHTML = shown.map(boardRow).join('')
    query('[data-board-count]', root).textContent = `${shown.length} von ${rows.length} passenden Items`
    more.hidden = rows.length <= 10
    more.textContent = open ? 'Weniger anzeigen' : `Alle ${rows.length} anzeigen`
    more.setAttribute('aria-expanded', String(open))
  }
  selects.forEach((select) => select.addEventListener('change', () => { mirror(shared()); render() }))
  more.addEventListener('click', () => { open = !open; render() })
  wireShare(root, () => boardCard(view()), () => `deadlock-item-ki-${view().sort}`, () => pageUrl(shared(), 'blind-board'))
  render()
}

const signatureText = ({ hero, signature }) => `<p class="sit-signature"><b>Eigenheit: ${escapeHtml(signature.item)}.</b>
  Macht ${percent(signature.share)} der Käufe von ${escapeHtml(hero)} aus, bei allen anderen Helden zusammen ${d2(signature.others)} %.
  Das ist ein rund ${factor(signature.factor)}-mal so großer Anteil.</p>`

const setupHeroes = (charts, params) => {
  const root = query('#helden-karte')
  const select = query('[data-hero-select]', root)
  const card = query('[data-hero-card]', root)
  select.innerHTML = HEROES.map((row) => `<option value="${heroSlug(row.hero)}">${escapeHtml(row.hero)}</option>`).join('')
  const wanted = params.get('held')
  const known = HEROES.some((row) => heroSlug(row.hero) === wanted)
  select.value = known ? wanted : 'shiv'
  const current = () => HEROES.find((row) => heroSlug(row.hero) === select.value)
  const render = () => {
    const row = current()
    card.innerHTML = `<p class="sit-hero-name">${escapeHtml(row.hero)}<small>Top 5 aus ${n0(row.buys)} Käufen, Anteil an allen Käufen des Helden</small></p>
      <div class="bl-chart bl-hbars"></div>${signatureText(row)}`
    charts.renderHBars(query('.bl-hbars', card), row.top.map((entry) => ({
      name: escapeHtml(entry.item), value: entry.share, display: percent(entry.share),
    })), { ariaLabel: `Meistgekaufte Items von ${escapeHtml(row.hero)}` })
  }
  const update = () => { mirror({ held: select.value }); render() }
  select.addEventListener('change', update)
  query('[data-hero-random]', root).addEventListener('click', () => {
    const others = HEROES.filter((row) => heroSlug(row.hero) !== select.value)
    select.value = heroSlug(others[Math.floor(Math.random() * others.length)].hero)
    update()
  })
  wireShare(root, () => heroCard(current()), () => `deadlock-einkaufszettel-${select.value}`, () => pageUrl({ held: select.value }, 'helden-karte'))
  render()
}

const clearHitAreas = () => queryAll('.bl-chart rect.bl-hit').forEach((rect) => {
  rect.setAttribute('fill', 'none')
  rect.setAttribute('pointer-events', 'all')
})

const start = () => {
  const charts = createCharts({ prefix: 'bl', maxBarWidth: 46, tooltipMinTop: 100 })
  const params = new URLSearchParams(window.location.search)
  queryAll('[data-fill]').forEach((node) => { node.textContent = FILL[node.dataset.fill] })
  ;[drawCompare, drawPatched, drawDecay, drawTransfer, drawRanks, drawPopular].forEach((draw) => draw(charts))
  clearHitAreas()
  keepTooltipsVisible('.sit-scroll')
  queryAll('[data-toggle]').forEach(setupToggle)
  setupBoard(params)
  setupHeroes(charts, params)
  wireTableToggles('bl')
}

if (typeof document !== 'undefined') start()
