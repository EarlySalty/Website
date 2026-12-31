import { formatMatches, formatUnixDate, formatUnixDateTime } from './shared.js'
import {
  closePanel,
  copyBuildLink,
  createHeroMedia,
  getAllHeroes,
  hasVoted,
  loadTierlistForBucket,
  matchesSearch,
  openPanel,
  renderMiniMarkdown,
  startTierlist,
  state,
  submitVote,
} from './tierlist-core.js'

const NO_VALUE = 'keine Angabe'
const VISIBLE_DELTA = 0.1
const SVG_NS = 'http://www.w3.org/2000/svg'
const THUMB_PATHS = [
  'M7 10v12',
  'M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z',
]
const STATUS_TEXT = {
  loading: { title: 'Tierliste wird geladen', text: 'Die aktuellen Winrates sind gleich da.' },
  error: { title: 'Tierliste nicht geladen', text: 'Die Daten sind gerade nicht erreichbar. Versuche es gleich noch einmal.' },
  empty: { title: 'Noch keine Tierliste', text: 'Für diese Auswahl liegen noch keine Winrates vor. Wähle oben einen anderen Skill.' },
}

const percentFormat = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const rangeFormat = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 })
const deltaFormat = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

let renderedHeroId = null

export function el(tag, className, ...children) {
  const node = document.createElement(tag)
  if (className) node.className = className
  node.append(...children)
  return node
}

export function percent(value) {
  return Number.isFinite(value) ? `${percentFormat.format(value)}\u00a0%` : NO_VALUE
}

function deltaTone(value) {
  if (Math.abs(value) < VISIBLE_DELTA) return 'flat'
  return value > 0 ? 'up' : 'down'
}

export function delta(value) {
  if (!Number.isFinite(value)) return el('span', 'app-delta', NO_VALUE)
  const sign = value > 0 ? '+' : value < 0 ? '−' : '±'
  const node = el('span', 'app-delta', `${sign}${deltaFormat.format(Math.abs(value))}`)
  node.dataset.tone = deltaTone(value)
  return node
}

export function tierRange({ min_wr: min, max_wr: max }) {
  if (Number.isFinite(min) && Number.isFinite(max)) return `${rangeFormat.format(min)} bis ${rangeFormat.format(max)}\u00a0% Winrate`
  if (Number.isFinite(min)) return `ab ${rangeFormat.format(min)}\u00a0% Winrate`
  if (Number.isFinite(max)) return `unter ${rangeFormat.format(max)}\u00a0% Winrate`
  return ''
}

export function heroesOf(tier) {
  return Array.isArray(tier.heroes) ? tier.heroes : []
}

export function heroCount(count) {
  return `${count} ${count === 1 ? 'Held' : 'Helden'}`
}

export function tierSlug(tierKey) {
  return String(tierKey).toLowerCase().replace('+', 'plus')
}

export function tierBadge(tierKey) {
  const badge = el('span', 'app-badge', tierKey)
  badge.dataset.tier = tierSlug(tierKey)
  return badge
}

export function isActive(hero) {
  return String(state.activeHeroId) === String(hero.hero_id)
}

export function markHero(node, hero) {
  node.dataset.heroCard = 'true'
  node.classList.toggle('is-dimmed', !matchesSearch(hero, state.search))
  node.classList.toggle('is-active', isActive(hero))
  return node
}

export function heroButton(hero, tierKey, className, ...children) {
  const button = el('button', className, ...children)
  button.type = 'button'
  button.dataset.focusKey = `hero-${hero.hero_id}`
  button.setAttribute('aria-expanded', String(isActive(hero)))
  button.addEventListener('click', () => openPanel(hero, tierKey))
  return button
}

export function portrait(hero, className) {
  const media = createHeroMedia(hero, className)
  if (media instanceof HTMLImageElement) media.alt = ''
  return media
}

export function heroRow(hero, tierKey, cells) {
  const row = el('tr', 'app-table__row')
  row.dataset.tier = tierSlug(tierKey)
  cells.forEach(({ label, content, className }) => {
    const cell = el('td', className, content)
    if (label) cell.dataset.label = label
    row.append(cell)
  })
  return markHero(row, hero)
}

export function detailRow(hero, columns) {
  const cell = el('td', '', detailSheet(hero))
  cell.colSpan = columns
  return el('tr', 'app-table__detail', cell)
}

export function tableHead(labels) {
  const row = el('tr')
  labels.forEach(({ label, className }) => {
    const cell = el('th', className, label)
    cell.scope = 'col'
    row.append(cell)
  })
  return el('thead', '', row)
}

function fact(label, value) {
  return el('div', 'app-fact', el('dt', '', label), el('dd', '', value))
}

function thumbIcon() {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  svg.classList.add('app-icon')
  THUMB_PATHS.forEach((d) => {
    const path = document.createElementNS(SVG_NS, 'path')
    path.setAttribute('d', d)
    svg.append(path)
  })
  return svg
}

function voteButton(build, vote, count, label) {
  const button = el('button', 'app-button app-button--vote', thumbIcon(), String(Number(count ?? 0)))
  button.type = 'button'
  button.dataset.vote = vote
  button.dataset.focusKey = `vote-${vote}-${build.build_id}`
  button.disabled = hasVoted(build.build_id) || state.pendingVotes.has(build.build_id)
  button.setAttribute('aria-label', `${build.build_name}: ${label}, bisher ${Number(count ?? 0)}`)
  button.addEventListener('click', () => void submitVote(build.build_id, vote))
  return button
}

function buildRow(build) {
  const author = build.author_name && build.author_name !== build.build_name ? ` von ${build.author_name}` : ''
  const copy = el('button', 'app-button app-button--primary', el('span', '', 'Link kopieren'))
  copy.type = 'button'
  copy.dataset.focusKey = `copy-${build.build_id}`
  copy.setAttribute('aria-label', `Link zu Build ${build.build_name} kopieren`)
  copy.addEventListener('click', () => void copyBuildLink(build.build_id))
  const note = hasVoted(build.build_id) ? ', schon bewertet' : ''
  return el(
    'li',
    'app-row',
    el('div', 'app-row__main', el('strong', '', build.build_name), el('small', '', `Build ${build.build_id}${author}${note}`)),
    el(
      'div',
      'app-row__actions',
      voteButton(build, 'up', build.upvotes, 'gut bewerten'),
      voteButton(build, 'down', build.downvotes, 'schlecht bewerten'),
      copy,
    ),
  )
}

function streamerLink(streamer) {
  const link = el('a', 'app-button', el('span', '', streamer.display_name))
  link.href = `https://twitch.tv/${encodeURIComponent(streamer.twitch_login)}`
  link.target = '_blank'
  link.rel = 'noreferrer noopener'
  return link
}

function sheetSection(title, content) {
  return el('section', 'app-sheet__section', el('h3', '', title), content)
}

function descriptionSection(hero) {
  const text = el('div', 'app-sheet__text')
  text.innerHTML = renderMiniMarkdown(hero.description)
  return sheetSection('Notizen', text)
}

export function detailSheet(hero) {
  const builds = hero.builds ?? []
  const streamers = hero.streamers ?? []
  const close = el('button', 'app-button app-sheet__close', el('span', '', 'Schließen'))
  close.type = 'button'
  close.dataset.focusKey = 'close'
  close.addEventListener('click', closePanel)

  const facts = el(
    'dl',
    'app-facts',
    fact('Winrate', percent(hero.wr)),
    fact('Veränderung', delta(hero.wr_change)),
    fact('Spiele', formatMatches(hero.matches)),
  )
  const sheet = el(
    'section',
    'app-sheet',
    el('header', 'app-sheet__head', portrait(hero, 'app-portrait app-portrait--large'), el('h2', 'app-sheet__title', hero.name), close, facts),
  )
  sheet.dataset.heroPanel = 'true'
  sheet.setAttribute('aria-label', `Details zu ${hero.name}`)
  if (String(hero.description ?? '').trim()) sheet.append(descriptionSection(hero))
  sheet.append(
    sheetSection(
      'Empfohlene Builds',
      builds.length ? el('ul', 'app-rows', ...builds.map(buildRow)) : el('p', 'app-muted', 'Für diesen Helden ist noch kein Build hinterlegt.'),
    ),
  )
  if (streamers.length) sheet.append(sheetSection('Streamer zum Zuschauen', el('div', 'app-actions', ...streamers.map(streamerLink))))
  return sheet
}

function renderStatus(container, status) {
  const { title, text } = STATUS_TEXT[status]
  const box = el('div', `app-state app-state--${status}`, el('strong', 'app-state__title', title), el('p', '', text))
  box.setAttribute('role', status === 'error' ? 'alert' : 'status')
  if (status === 'error') {
    const retry = el('button', 'app-button app-button--primary', el('span', '', 'Erneut laden'))
    retry.type = 'button'
    retry.addEventListener('click', () => void loadTierlistForBucket(state.bucket))
    box.append(retry)
  }
  container.replaceChildren(box)
  document.getElementById('hero-count').textContent = ''
}

function showCount() {
  const heroes = getAllHeroes()
  const hits = heroes.filter((hero) => matchesSearch(hero, state.search)).length
  const count = document.getElementById('hero-count')
  if (hits === heroes.length) count.textContent = heroCount(heroes.length)
  else count.textContent = hits ? `${hits} von ${heroCount(heroes.length)}` : 'Kein Held gefunden'
}

function restoreFocus(container, focusKey, lastHeroId) {
  if (!focusKey) return
  const find = (key) => container.querySelector(`[data-focus-key="${CSS.escape(key)}"]:not(:disabled)`)
  const target = find(focusKey) ?? find(`hero-${state.activeHeroId ?? lastHeroId}`)
  target?.focus({ preventScroll: true })
}

function renderKeepingFocus(renderLook) {
  return (container, tiers) => {
    const focused = document.activeElement?.closest('[data-focus-key]')
    const focusKey = container.contains(focused) ? focused.dataset.focusKey : null
    const lastHeroId = renderedHeroId
    container.replaceChildren(renderLook(tiers))
    renderedHeroId = state.activeHeroId
    showCount()
    restoreFocus(container, focusKey, lastHeroId)
    if (state.activeHeroId !== null && state.activeHeroId !== lastHeroId) {
      container.querySelector('[data-hero-panel]')?.scrollIntoView({ block: 'nearest' })
    }
  }
}

function markPressed(selector, isPressed) {
  document.querySelectorAll(selector).forEach((button) => {
    button.setAttribute('aria-pressed', String(isPressed(button)))
  })
}

function syncControls() {
  markPressed('[data-view-mode]', (button) => button.dataset.viewMode === state.viewMode)
  markPressed('[data-bucket]', (button) => button.dataset.bucket === state.bucket)
}

function bindBucketButtons() {
  document.querySelectorAll('[data-bucket]').forEach((button) => {
    button.addEventListener('click', () => {
      if (button.dataset.bucket !== state.bucket) void loadTierlistForBucket(button.dataset.bucket)
    })
  })
}

function datesText(tierlist) {
  const parts = []
  if (Number.isFinite(tierlist?.patch_unix)) parts.push(`Patch ${formatUnixDate(tierlist.patch_unix)}`)
  if (Number.isFinite(tierlist?.last_updated)) parts.push(`aktualisiert ${formatUnixDateTime(tierlist.last_updated)}`)
  return parts.join(' · ') || 'Stand derzeit unbekannt'
}

function renderDates(tierlist) {
  document.getElementById('tierlist-dates').textContent = datesText(tierlist)
}

export function startLook(renderLook) {
  bindBucketButtons()
  void startTierlist({ renderStatus, renderDates, syncControls, renderTiers: renderKeepingFocus(renderLook) })
}
