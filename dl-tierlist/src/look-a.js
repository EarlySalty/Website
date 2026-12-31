import './look-a.css'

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
  tierRange,
} from './look-parts.js'

const COLUMNS = [
  { label: 'Held' },
  { label: 'Winrate', className: 'is-number' },
  { label: 'Veränderung', className: 'is-number' },
  { label: 'Spiele', className: 'is-number' },
]

function heroTile(hero, tierKey) {
  const tile = heroButton(
    hero,
    tierKey,
    'app-tile',
    portrait(hero, 'app-tile__image'),
    el('span', 'app-tile__name', hero.name),
    el('span', 'app-tile__facts', el('strong', '', percent(hero.wr)), delta(hero.wr_change)),
  )
  return markHero(tile, hero)
}

function heroGrid(tier) {
  const grid = el('div', 'hero-grid')
  heroesOf(tier).forEach((hero) => {
    grid.append(heroTile(hero, tier.key))
    if (isActive(hero)) grid.append(detailSheet(hero))
  })
  return grid
}

function tableRow(hero, tierKey) {
  const name = heroButton(hero, tierKey, 'app-table__open', portrait(hero, 'app-portrait'), el('span', '', hero.name))
  return heroRow(hero, tierKey, [
    { content: name },
    { label: 'Winrate', className: 'is-number is-strong', content: percent(hero.wr) },
    { label: 'Veränderung', className: 'is-number', content: delta(hero.wr_change) },
    { label: 'Spiele', className: 'is-number', content: formatMatches(hero.matches) },
  ])
}

function heroTable(tier) {
  const body = el('tbody')
  heroesOf(tier).forEach((hero) => {
    body.append(tableRow(hero, tier.key))
    if (isActive(hero)) body.append(detailRow(hero, COLUMNS.length))
  })
  return el('table', 'app-table', tableHead(COLUMNS), body)
}

function tierContent(tier) {
  const heroes = heroesOf(tier)
  if (!heroes.length) return el('p', 'app-muted tier__empty', 'In diesem Tier steht gerade kein Held.')
  return state.viewMode === 'list' ? heroTable(tier) : heroGrid(tier)
}

function tierSection(tier) {
  const header = el(
    'header',
    'app-paper tier__head',
    el('span', 'tier__key', tier.key),
    el('div', 'tier__copy', el('h2', 'tier__title', tier.title ?? `Tier ${tier.key}`), el('p', '', tierRange(tier))),
    el('span', 'app-tape', heroCount(heroesOf(tier).length)),
  )
  return el('section', 'tier', header, tierContent(tier))
}

startLook((tiers) => {
  const fragment = document.createDocumentFragment()
  fragment.append(...tiers.map(tierSection))
  return fragment
})
