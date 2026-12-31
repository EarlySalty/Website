import './look-b.css'

import { formatMatches } from './shared.js'
import { state } from './tierlist-core.js'
import {
  delta,
  detailRow,
  detailSheet,
  el,
  heroButton,
  heroCount,
  heroesOf,
  heroRow,
  isActive,
  markHero,
  percent,
  portrait,
  startLook,
  tableHead,
  tierBadge,
  tierRange,
  tierSlug,
} from './look-parts.js'

const COLUMNS = [
  { label: 'Tier' },
  { label: 'Held' },
  { label: 'Winrate' },
  { label: 'Veränderung', className: 'is-number' },
  { label: 'Spiele', className: 'is-number' },
]
const METER_REACH = 10
const BALANCED = 50

function meter(winrate) {
  const offset = Math.max(-1, Math.min(1, (winrate - BALANCED) / METER_REACH)) * 50
  const bar = el('span', 'app-meter__bar')
  bar.style.left = `${Math.min(50, 50 + offset)}%`
  bar.style.width = `${Math.abs(offset)}%`
  const track = el('span', 'app-meter', bar)
  track.setAttribute('aria-hidden', 'true')
  return track
}

function winrate(hero) {
  const cell = el('span', 'app-rate', el('strong', '', percent(hero.wr)))
  if (Number.isFinite(hero.wr)) {
    cell.dataset.tone = hero.wr >= BALANCED ? 'up' : 'down'
    cell.append(meter(hero.wr))
  }
  return cell
}

function heroCell(hero, tierKey) {
  const cell = heroButton(
    hero,
    tierKey,
    'app-tile',
    portrait(hero, 'app-tile__image'),
    el('span', 'app-tile__copy', el('span', 'app-tile__name', hero.name), el('span', 'app-tile__facts', el('strong', '', percent(hero.wr)), delta(hero.wr_change))),
  )
  return markHero(cell, hero)
}

function tierLane(tier) {
  const heroes = heroesOf(tier)
  const label = el(
    'header',
    'lane__label',
    el('span', 'lane__key', tier.key),
    el('div', '', el('h3', 'lane__title', tier.title ?? `Tier ${tier.key}`), el('p', '', tierRange(tier)), el('p', '', heroCount(heroes.length))),
  )
  label.dataset.tier = tierSlug(tier.key)
  const grid = el('div', 'hero-grid')
  heroes.forEach((hero) => {
    grid.append(heroCell(hero, tier.key))
    if (isActive(hero)) grid.append(detailSheet(hero))
  })
  if (!heroes.length) grid.append(el('p', 'app-muted lane__empty', 'In diesem Tier steht gerade kein Held.'))
  return el('section', 'lane', label, grid)
}

function tableRow(hero, tierKey) {
  const name = heroButton(hero, tierKey, 'app-table__open', portrait(hero, 'app-portrait'), el('span', '', hero.name))
  return heroRow(hero, tierKey, [
    { className: 'is-tier', content: tierBadge(tierKey) },
    { className: 'is-name', content: name },
    { label: 'Winrate', className: 'is-rate', content: winrate(hero) },
    { label: 'Veränderung', className: 'is-number', content: delta(hero.wr_change) },
    { label: 'Spiele', className: 'is-number is-quiet', content: formatMatches(hero.matches) },
  ])
}

function heroTable(tiers) {
  const body = el('tbody')
  tiers.forEach((tier) => {
    heroesOf(tier).forEach((hero) => {
      body.append(tableRow(hero, tier.key))
      if (isActive(hero)) body.append(detailRow(hero, COLUMNS.length))
    })
  })
  return el('table', 'app-table', tableHead(COLUMNS), body)
}

function stripItem(label, value, note) {
  return el('div', 'app-strip__item', el('dt', '', label), el('dd', '', el('strong', '', value), el('small', '', note)))
}

function best(heroes, key) {
  return heroes.reduce((top, hero) => (hero[key] > top[key] ? hero : top))
}

function statStrip(tiers) {
  const heroes = tiers.flatMap(heroesOf).filter((hero) => Number.isFinite(hero.wr) && Number.isFinite(hero.matches))
  if (!heroes.length) return ''
  const strongest = best(heroes, 'wr')
  const popular = best(heroes, 'matches')
  const weakest = heroes.reduce((low, hero) => (hero.wr < low.wr ? hero : low))
  const winning = heroes.filter((hero) => hero.wr >= BALANCED).length
  return el(
    'dl',
    'app-strip',
    stripItem('Höchste Winrate', strongest.name, percent(strongest.wr)),
    stripItem('Niedrigste Winrate', weakest.name, percent(weakest.wr)),
    stripItem('Meistgespielt', popular.name, `${formatMatches(popular.matches)} Spiele`),
    stripItem(`Ab ${BALANCED}\u00a0% Winrate`, String(winning), `von ${heroCount(heroes.length)}`),
  )
}

startLook((tiers) => {
  const fragment = document.createDocumentFragment()
  const heading = el('h2', 'app-backer', el('span', '', 'Helden nach Winrate'))
  const hasHeroes = tiers.some((tier) => heroesOf(tier).length)
  const content = state.viewMode === 'list' && hasHeroes ? heroTable(tiers) : el('div', 'lanes', ...tiers.map(tierLane))
  fragment.append(statStrip(tiers), heading, content)
  return fragment
})
