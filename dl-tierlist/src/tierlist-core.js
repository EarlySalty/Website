import {
  fetchTierlist,
  formatMatches,
  formatUnixDate,
  formatUnixDateTime,
  getInitialBucket,
  getInitialViewMode,
  normalizeBucket,
  persistBucket,
  persistViewMode,
  postBuildVote,
  resolveAssetUrl,
  syncBucketInUrl,
} from './shared.js'

const FALLBACK_TOAST = 'Aktuelle Daten sind gerade nicht erreichbar. Es wird der zuletzt gespeicherte Stand angezeigt.'
const BUILD_LINK_BASE = 'https://www.deadlock-api.com/builds/'

export const state = {
  bucket: getInitialBucket(),
  viewMode: getInitialViewMode(),
  search: '',
  tierlist: null,
  status: 'loading',
  loadId: 0,
  activeHeroId: null,
  activeTierKey: null,
  pendingVotes: new Set(),
  toastTimer: 0,
}

let view = null

function qs(id) {
  return document.getElementById(id)
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function sanitizeUrl(value) {
  try {
    const url = new URL(value)
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      return url.toString()
    }
  } catch {
    // Ignore invalid URLs.
  }

  return ''
}

function renderInlineMarkdown(text) {
  return escapeHtml(text)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) => {
      const safeUrl = sanitizeUrl(url)
      if (!safeUrl) {
        return escapeHtml(label)
      }

      return `<a href="${safeUrl}" target="_blank" rel="noreferrer noopener">${label}</a>`
    })
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/_([^_]+)_/g, '<em>$1</em>')
}

export function renderMiniMarkdown(source) {
  const text = String(source ?? '').trim()
  if (!text) {
    return '<p class="panel-empty">Keine Beschreibung vorhanden.</p>'
  }

  return text
    .split(/\n{2,}/)
    .filter(Boolean)
    .map((paragraph) => `<p>${renderInlineMarkdown(paragraph).replace(/\n/g, '<br>')}</p>`)
    .join('')
}

function getVoteStorageKey(buildId) {
  return `vote_${buildId}`
}

export function hasVoted(buildId) {
  try {
    return Boolean(window.localStorage.getItem(getVoteStorageKey(buildId)))
  } catch {
    return false
  }
}

function markVoted(buildId, vote) {
  try {
    window.localStorage.setItem(getVoteStorageKey(buildId), vote)
  } catch {
    // Ignore storage failures.
  }
}

function showToast(message, isError = false) {
  const toast = qs('toast')
  if (!toast) {
    return
  }

  if (state.toastTimer) {
    window.clearTimeout(state.toastTimer)
  }

  toast.textContent = message
  toast.classList.toggle('is-error', isError)
  toast.classList.add('is-visible')

  state.toastTimer = window.setTimeout(() => {
    toast.classList.remove('is-visible')
  }, 3200)
}

function getHeroInitial(name) {
  return String(name ?? '?')
    .trim()
    .slice(0, 1)
    .toUpperCase()
}

export function createHeroMedia(hero, className = 'tier-card__image') {
  const resolved = resolveAssetUrl(hero.image_url)
  if (resolved) {
    const img = document.createElement('img')
    img.className = className
    img.src = resolved
    img.alt = `${hero.name} Portrait`
    img.loading = 'lazy'
    img.decoding = 'async'
    img.onerror = () => {
      img.replaceWith(createHeroPlaceholder(hero, `${className} is-placeholder`))
    }
    return img
  }

  return createHeroPlaceholder(hero, `${className} is-placeholder`)
}

function createHeroPlaceholder(hero, className) {
  const placeholder = document.createElement('div')
  placeholder.className = className
  placeholder.textContent = getHeroInitial(hero.name)
  placeholder.setAttribute('aria-label', `${hero.name} Platzhalter`)
  return placeholder
}

export function getTierRangeLabel(tier) {
  if (!tier) {
    return '—'
  }

  if (Number.isFinite(tier.min_wr) && tier.max_wr == null) {
    return `≥ ${Number(tier.min_wr).toFixed(0)}% WR`
  }

  if (Number.isFinite(tier.min_wr) && Number.isFinite(tier.max_wr)) {
    return `${Number(tier.min_wr).toFixed(0)}–${Number(tier.max_wr).toFixed(0)}% WR`
  }

  if (tier.max_wr != null) {
    return `< ${Number(tier.max_wr).toFixed(0)}% WR`
  }

  return '—'
}

export function getAllHeroes() {
  return Array.isArray(state.tierlist?.tiers)
    ? state.tierlist.tiers.flatMap((tier) => tier.heroes ?? [])
    : []
}

function findHero(heroId) {
  return getAllHeroes().find((hero) => String(hero.hero_id) === String(heroId)) ?? null
}

function findBuild(buildId) {
  for (const hero of getAllHeroes()) {
    const build = (hero.builds ?? []).find((item) => Number(item.build_id) === Number(buildId))
    if (build) {
      return build
    }
  }
  return null
}

export function matchesSearch(hero, query) {
  if (!query) {
    return true
  }

  const needle = query.trim().toLowerCase()
  if (!needle) {
    return true
  }

  return [hero.name, hero.slug]
    .filter(Boolean)
    .some((value) => String(value).toLowerCase().includes(needle))
}

export function closePanel() {
  if (!state.activeHeroId) {
    return
  }

  state.activeHeroId = null
  state.activeTierKey = null
  renderTierlist()
}

export function openPanel(hero, tierKey) {
  if (String(state.activeHeroId) === String(hero.hero_id)) {
    closePanel()
    return
  }

  state.activeHeroId = hero.hero_id
  state.activeTierKey = tierKey
  renderTierlist()
}

export async function copyBuildLink(buildId) {
  const link = `${BUILD_LINK_BASE}${buildId}`
  try {
    await navigator.clipboard.writeText(link)
    showToast(`Build-Link kopiert: ${buildId}`)
  } catch (error) {
    console.error('Build-Link konnte nicht kopiert werden:', error)
    showToast('Build-Link konnte nicht kopiert werden', true)
  }
}

export async function submitVote(buildId, vote) {
  if (hasVoted(buildId) || state.pendingVotes.has(buildId)) {
    return
  }

  state.pendingVotes.add(buildId)
  renderTierlist()

  try {
    const payload = await postBuildVote(buildId, vote)
    const build = findBuild(buildId)
    if (build) {
      build.upvotes = Number(payload?.upvotes ?? build.upvotes ?? 0)
      build.downvotes = Number(payload?.downvotes ?? build.downvotes ?? 0)
    }
    markVoted(buildId, vote)
    showToast(vote === 'up' ? 'Build positiv bewertet' : 'Build negativ bewertet')
  } catch (error) {
    console.error('Bewertung konnte nicht gespeichert werden:', error)
    if (error?.status === 429) {
      showToast('Zu viele Bewertungen in kurzer Zeit. Bitte warte einen Moment.', true)
    } else if (error?.status === 404) {
      showToast('Build nicht gefunden', true)
    } else {
      showToast('Vote konnte nicht gespeichert werden', true)
    }
  } finally {
    state.pendingVotes.delete(buildId)
    renderTierlist()
  }
}

function datesText(tierlist) {
  const parts = []
  if (Number.isFinite(tierlist?.patch_unix)) parts.push(`Patch ${formatUnixDate(tierlist.patch_unix)}`)
  if (Number.isFinite(tierlist?.last_updated)) parts.push(`aktualisiert ${formatUnixDateTime(tierlist.last_updated)}`)
  return parts.join(' · ') || 'Stand derzeit unbekannt'
}

function renderSummary() {
  qs('tierlist-dates').textContent = datesText(state.tierlist)

  const minMatchesEl = qs('min-matches')
  if (minMatchesEl) minMatchesEl.textContent = formatMatches(state.tierlist?.min_matches)

  const description = qs('tierlist-description')
  if (description) {
    const text = String(state.tierlist?.description ?? '').trim()
    description.textContent = text || 'Automatisch gruppiert nach aktueller Winrate im gewählten Skill-Bucket.'
  }
}

function renderTierlist() {
  const container = qs('tierlist-container')
  const tiers = Array.isArray(state.tierlist?.tiers) ? state.tierlist.tiers : []

  document.body.classList.toggle('is-list-mode', state.viewMode === 'list')
  document.body.classList.toggle('is-grid-mode', state.viewMode !== 'list')

  if (state.status !== 'ready') {
    view.renderStatus(container, state.status)
    return
  }

  if (!tiers.length) {
    view.renderStatus(container, 'empty')
    return
  }

  view.renderTiers(container, tiers)
}

function syncControls() {
  const bucketSelect = qs('bucket-select')
  if (bucketSelect) bucketSelect.value = normalizeBucket(state.bucket)

  const gridButton = qs('view-grid')
  const listButton = qs('view-list')
  const isList = state.viewMode === 'list'
  gridButton.classList.toggle('is-active', !isList)
  listButton.classList.toggle('is-active', isList)
  view.syncControls?.()
}

export async function loadTierlistForBucket(bucket) {
  state.bucket = normalizeBucket(bucket)
  persistBucket(state.bucket)
  syncBucketInUrl(state.bucket)
  syncControls()
  state.activeHeroId = null
  state.activeTierKey = null

  state.status = 'loading'
  state.loadId += 1
  const loadId = state.loadId
  renderTierlist()

  try {
    const result = await fetchTierlist(state.bucket)
    if (loadId !== state.loadId) {
      return
    }
    state.tierlist = result.data
    state.status = 'ready'
    renderSummary()
    renderTierlist()

    if (result.source !== 'live') {
      showToast(FALLBACK_TOAST)
    }
  } catch (error) {
    console.error('Tierliste konnte nicht geladen werden:', error)
    if (loadId !== state.loadId) {
      return
    }
    state.tierlist = null
    state.status = 'error'
    renderSummary()
    renderTierlist()
  }
}

function bindEvents() {
  qs('bucket-select')?.addEventListener('change', (event) => {
    void loadTierlistForBucket(event.target.value)
  })

  qs('hero-search').addEventListener('input', (event) => {
    state.search = event.target.value

    if (state.activeHeroId) {
      const hero = findHero(state.activeHeroId)
      if (hero && !matchesSearch(hero, state.search)) {
        state.activeHeroId = null
        state.activeTierKey = null
      }
    }

    renderTierlist()
  })

  document.querySelectorAll('[data-view-mode]').forEach((button) => {
    button.addEventListener('click', () => {
      const nextMode = button.getAttribute('data-view-mode') === 'list' ? 'list' : 'grid'
      if (state.viewMode === nextMode) {
        return
      }

      state.viewMode = nextMode
      persistViewMode(nextMode)
      syncControls()
      renderTierlist()
    })
  })

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closePanel()
    }
  })

  document.addEventListener('mousedown', (event) => {
    if (!state.activeHeroId) {
      return
    }

    const target = event.target
    if (!(target instanceof Element)) {
      return
    }

    if (target.closest('[data-hero-card="true"]') || target.closest('[data-hero-panel="true"]')) {
      return
    }

    closePanel()
  })
}

export async function startTierlist(pageView) {
  view = pageView
  qs('year').textContent = String(new Date().getFullYear())
  syncControls()
  bindEvents()
  await loadTierlistForBucket(state.bucket)
}
