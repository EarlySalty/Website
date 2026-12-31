import './main.css'

import { formatMatches, formatPercent, formatWinrateDelta } from './shared.js'
import {
  closePanel,
  copyBuildLink,
  createHeroMedia,
  getTierRangeLabel,
  hasVoted,
  matchesSearch,
  openPanel,
  renderMiniMarkdown,
  startTierlist,
  state,
  submitVote,
} from './tierlist-core.js'

function createBuildCard(build) {
  const voted = hasVoted(build.build_id)
  const pending = state.pendingVotes.has(build.build_id)
  const card = document.createElement('article')
  card.className = 'build-card'

  const head = document.createElement('div')
  head.className = 'build-card__head'

  const nameButton = document.createElement('button')
  nameButton.type = 'button'
  nameButton.className = 'build-card__name'
  nameButton.textContent = `${build.build_name} (${build.build_id})`
  nameButton.addEventListener('click', () => {
    void copyBuildLink(build.build_id)
  })

  const author = document.createElement('span')
  author.className = 'build-card__author'
  author.textContent = `von ${build.author_name}`

  head.append(nameButton, author)
  card.append(head)

  const votes = document.createElement('div')
  votes.className = 'build-card__votes'

  const up = document.createElement('button')
  up.type = 'button'
  up.className = 'vote-button'
  up.textContent = `👍 ${Number(build.upvotes ?? 0)}`
  up.disabled = voted || pending
  up.title = voted ? 'Bereits abgestimmt' : 'Build positiv bewerten'
  up.addEventListener('click', () => {
    void submitVote(build.build_id, 'up')
  })

  const down = document.createElement('button')
  down.type = 'button'
  down.className = 'vote-button vote-button--down'
  down.textContent = `👎 ${Number(build.downvotes ?? 0)}`
  down.disabled = voted || pending
  down.title = voted ? 'Bereits abgestimmt' : 'Build negativ bewerten'
  down.addEventListener('click', () => {
    void submitVote(build.build_id, 'down')
  })

  votes.append(up, down)
  card.append(votes)

  if (voted) {
    const hint = document.createElement('p')
    hint.className = 'build-card__hint'
    hint.textContent = 'Bereits abgestimmt'
    card.append(hint)
  }

  return card
}

function createStreamerLink(streamer) {
  const link = document.createElement('a')
  link.className = 'streamer-button'
  link.href = `https://twitch.tv/${streamer.twitch_login}`
  link.target = '_blank'
  link.rel = 'noreferrer noopener'
  link.textContent = streamer.display_name
  link.title = `Twitch: ${streamer.twitch_login}`
  return link
}

function createPanel(hero) {
  const panel = document.createElement('section')
  panel.className = 'hero-panel'
  panel.dataset.heroPanel = 'true'

  const header = document.createElement('div')
  header.className = 'hero-panel__header'

  const heroSummary = document.createElement('div')
  heroSummary.className = 'hero-panel__hero'
  heroSummary.append(createHeroMedia(hero, 'hero-panel__image'))

  const copy = document.createElement('div')
  copy.className = 'hero-panel__copy'

  const title = document.createElement('h2')
  title.textContent = hero.name

  const stats = document.createElement('div')
  stats.className = 'hero-panel__stats'

  const wr = document.createElement('span')
  wr.className = 'stat-pill'
  wr.textContent = `Winrate ${formatPercent(hero.wr)}`

  const delta = formatWinrateDelta(hero.wr_change)
  const change = document.createElement('span')
  change.className = `stat-pill stat-pill--${delta.tone}`
  change.textContent = `Δ ${delta.text}`

  const matches = document.createElement('span')
  matches.className = 'stat-pill'
  matches.textContent = `${formatMatches(hero.matches)} Matches`

  stats.append(wr, change, matches)
  copy.append(title, stats)
  heroSummary.append(copy)

  const close = document.createElement('button')
  close.type = 'button'
  close.className = 'hero-panel__close'
  close.textContent = 'Schließen'
  close.addEventListener('click', closePanel)

  header.append(heroSummary, close)
  panel.append(header)

  const body = document.createElement('div')
  body.className = 'hero-panel__body'

  const description = document.createElement('section')
  description.className = 'panel-section'
  description.innerHTML = `
    <div class="panel-section__head">
      <h3>Hero Notes</h3>
    </div>
    <div class="panel-section__content markdown-content">${renderMiniMarkdown(hero.description)}</div>
  `

  const buildsSection = document.createElement('section')
  buildsSection.className = 'panel-section'
  const buildsHead = document.createElement('div')
  buildsHead.className = 'panel-section__head'
  buildsHead.innerHTML = '<h3>Recommended Builds</h3>'
  buildsSection.append(buildsHead)

  const buildsBody = document.createElement('div')
  buildsBody.className = 'panel-grid'
  if (Array.isArray(hero.builds) && hero.builds.length) {
    hero.builds.forEach((build) => buildsBody.append(createBuildCard(build)))
  } else {
    buildsBody.innerHTML = '<p class="panel-empty">Keine Builds hinterlegt.</p>'
  }
  buildsSection.append(buildsBody)

  const streamersSection = document.createElement('section')
  streamersSection.className = 'panel-section'
  const streamersHead = document.createElement('div')
  streamersHead.className = 'panel-section__head'
  streamersHead.innerHTML = '<h3>Players to Watch</h3>'
  streamersSection.append(streamersHead)

  const streamersBody = document.createElement('div')
  streamersBody.className = 'streamer-list'
  if (Array.isArray(hero.streamers) && hero.streamers.length) {
    hero.streamers.forEach((streamer) => streamersBody.append(createStreamerLink(streamer)))
  } else {
    streamersBody.innerHTML = '<p class="panel-empty">Keine Streamer hinterlegt.</p>'
  }
  streamersSection.append(streamersBody)

  body.append(description, buildsSection, streamersSection)
  panel.append(body)
  return panel
}

function createHeroCard(hero, tierKey) {
  const isMatch = matchesSearch(hero, state.search)
  const delta = formatWinrateDelta(hero.wr_change)
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'tier-card'
  button.dataset.heroCard = 'true'
  button.dataset.heroId = String(hero.hero_id)
  button.dataset.tierKey = tierKey
  button.classList.toggle('is-dimmed', !isMatch)
  button.classList.toggle('is-active', String(state.activeHeroId) === String(hero.hero_id))
  button.setAttribute('aria-pressed', String(state.activeHeroId) === String(hero.hero_id) ? 'true' : 'false')
  button.addEventListener('click', () => openPanel(hero, tierKey))

  button.append(createHeroMedia(hero))

  const name = document.createElement('span')
  name.className = 'tier-card__name'
  name.textContent = hero.name

  const stats = document.createElement('span')
  stats.className = 'tier-card__stats'

  const wr = document.createElement('span')
  wr.className = 'stat-pill'
  wr.textContent = formatPercent(hero.wr)

  const change = document.createElement('span')
  change.className = `stat-pill stat-pill--${delta.tone}`
  change.textContent = delta.text

  stats.append(wr, change)
  button.append(name, stats)
  return button
}

const STATUS_MARKUP = {
  loading: '<div class="loading-state">Lade Tierliste…</div>',
  error: '<div class="error-state">Tierliste konnte nicht geladen werden.</div>',
  empty: '<div class="empty-state">Keine Tierdaten vorhanden.</div>',
}

function renderStatus(container, status) {
  container.innerHTML = STATUS_MARKUP[status]
}

function renderTiers(container, tiers) {
  container.innerHTML = ''
  const fragment = document.createDocumentFragment()

  tiers.forEach((tier) => {
    const section = document.createElement('section')
    section.className = 'tier-band'
    section.dataset.tierKey = tier.key
    section.style.setProperty('--tier-accent', `var(--tier-${String(tier.key).toLowerCase().replace('+', 'plus')})`)

    const header = document.createElement('div')
    header.className = 'tier-band__header'

    const headline = document.createElement('div')
    headline.className = 'tier-band__headline'

    const key = document.createElement('span')
    key.className = 'tier-band__key'
    key.textContent = tier.key

    const copy = document.createElement('div')
    copy.className = 'tier-band__copy'

    const title = document.createElement('strong')
    title.textContent = String(tier.title ?? tier.key).toUpperCase()

    const range = document.createElement('span')
    range.textContent = getTierRangeLabel(tier)

    copy.append(title, range)
    headline.append(key, copy)

    const count = document.createElement('span')
    count.className = 'tier-band__count'
    count.textContent = `${Array.isArray(tier.heroes) ? tier.heroes.length : 0} Heroes`

    header.append(headline, count)
    section.append(header)

    const body = document.createElement('div')
    body.className = 'tier-band__body'

    if (!Array.isArray(tier.heroes) || tier.heroes.length === 0) {
      body.innerHTML = '<p class="panel-empty">Keine Heroes in diesem Tier.</p>'
    } else {
      tier.heroes.forEach((hero) => {
        body.append(createHeroCard(hero, tier.key))
      })
    }

    section.append(body)

    if (String(state.activeTierKey) === String(tier.key) && state.activeHeroId != null) {
      const hero = (tier.heroes ?? []).find(
        (item) => String(item.hero_id) === String(state.activeHeroId),
      )

      if (hero) {
        section.append(createPanel(hero))
      }
    }

    fragment.append(section)
  })

  container.append(fragment)
}

void startTierlist({ renderStatus, renderTiers })
