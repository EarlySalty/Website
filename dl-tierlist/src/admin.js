import './admin.css'
import { createTableState, renderHeroTable, renderOverview, toggleSort, weekSummary } from './admin-overview.js'
import { ASSET_BASE, escapeHtml, resolveAssetUrl } from './admin-util.js'
import { formatDateInput } from './shared.js'

const SECTION_KEYS = ['description', 'streamers', 'builds']
const SCREENS = ['loading-screen', 'gate-screen', 'login-screen', 'app-shell']
const READ_TIMEOUT_MS = 15000
const SETTINGS_FIELDS = {
  s_plus_min: 'settings-s-plus',
  s_min: 'settings-s',
  a_min: 'settings-a',
  b_min: 'settings-b',
  min_matches: 'settings-min-matches',
  refresh_interval_seconds: 'settings-refresh-interval',
  auto_patch: 'settings-patch-auto',
  patch_date: 'settings-patch-date',
  description_text: 'settings-description',
}
const PAGES = {
  overview: { title: 'Übersicht', subtitle: 'Was gerade offen ist und wie sich die Helden entwickeln.' },
  heroes: { title: 'Helden', subtitle: 'Beschreibung, Builds und Streamer je Held.' },
  settings: { title: 'Einstellungen', subtitle: 'Stufen, Aktualisierung und Patch.' },
}

class ApiError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }

  get isAgent() {
    return this.code.startsWith('agent_')
  }
}

const state = {
  apiBase: resolveApiBase(),
  activeTab: 'overview',
  overview: { status: 'loading', data: null },
  table: createTableState(),
  catalog: 'loading',
  booting: true,
  bootSessionError: null,
  user: null,
  heroSearch: '',
  heroPreviewEnabled: false,
  heroes: [],
  heroDrafts: new Map(),
  selectedHeroId: null,
  wantedHeroId: null,
  overviewRequest: 0,
  settingsDraft: null,
  settingsSaved: null,
  isSavingSettings: false,
  isRefreshing: false,
}

let toastTimeout = null

function resolveApiBase() {
  const meta = document.querySelector('meta[name="tierlist-api-base"]')?.content?.trim()
  const globalValue =
    typeof window !== 'undefined' && typeof window.TIERLIST_API_BASE === 'string'
      ? window.TIERLIST_API_BASE.trim()
      : ''
  const base = globalValue || meta || ''
  if (!base || base === '/') {
    return ''
  }

  return base.endsWith('/') ? base.slice(0, -1) : base
}

function apiUrl(path) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  return `${state.apiBase}${normalizedPath}`
}

async function api(path, { method = 'GET', body } = {}) {
  let response
  try {
    response = await fetch(apiUrl(path), {
      method,
      credentials: 'include',
      headers: method === 'GET' ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: method === 'GET' ? AbortSignal.timeout(READ_TIMEOUT_MS) : undefined,
    })
  } catch {
    throw new ApiError(0, '', '')
  }

  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    throw new ApiError(response.status, String(payload?.error ?? ''), String(payload?.message ?? ''))
  }
  if (payload === null && method === 'GET') {
    throw new ApiError(response.status, '', '')
  }
  return payload
}

function showToast(message, isError = false) {
  const toast = document.getElementById('toast')
  if (!toast) {
    return
  }

  if (toastTimeout) {
    clearTimeout(toastTimeout)
  }

  toast.textContent = message
  toast.classList.toggle('is-error', isError)
  toast.hidden = false

  requestAnimationFrame(() => {
    toast.classList.add('is-visible')
  })

  toastTimeout = window.setTimeout(() => {
    toast.classList.remove('is-visible')
    window.setTimeout(() => {
      toast.hidden = true
    }, 180)
  }, 3200)
}

function showScreen(id) {
  SCREENS.forEach((screen) => {
    document.getElementById(screen).hidden = screen !== id
  })
}

function showGate(title, message, { agentExit = false, retry = false } = {}) {
  document.getElementById('gate-title').textContent = title
  document.getElementById('gate-message').textContent = message
  document.getElementById('gate-agent-exit').hidden = !agentExit
  document.getElementById('gate-retry').hidden = !retry
  showScreen('gate-screen')
}

function showLogin(expired) {
  document.getElementById('login-title').textContent = expired ? 'Sitzung abgelaufen' : 'Tierliste verwalten'
  showScreen('login-screen')
}

function showAgentNotice(message) {
  document.getElementById('agent-message').textContent = message
  document.getElementById('agent-banner').hidden = false
}

function handleSessionError(error) {
  if (!(error instanceof ApiError)) {
    return false
  }

  if (state.booting) {
    if (!error.isAgent && error.status !== 401) {
      return false
    }
    state.bootSessionError ??= error
    return true
  }

  if (error.isAgent) {
    if (error.status === 401) {
      showGate('Agenten-Sitzung ungültig', error.message, { agentExit: true })
    } else {
      showAgentNotice(error.message)
      showToast(error.message, true)
    }
    return true
  }

  if (error.status === 401) {
    state.user = null
    showLogin(true)
    return true
  }

  return false
}

function renderInlineMarkdown(text) {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])_([^_]+)_/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
}

function renderMarkdown(text) {
  const source = String(text ?? '').trim()
  if (!source) {
    return '<p class="empty-preview">Noch keine Beschreibung.</p>'
  }

  const lines = source.split(/\r?\n/)
  const blocks = []
  let listItems = []
  let paragraph = []

  const flushParagraph = () => {
    if (!paragraph.length) {
      return
    }
    blocks.push(`<p>${renderInlineMarkdown(paragraph.join(' '))}</p>`)
    paragraph = []
  }

  const flushList = () => {
    if (!listItems.length) {
      return
    }
    blocks.push(`<ul>${listItems.map((item) => `<li>${renderInlineMarkdown(item)}</li>`).join('')}</ul>`)
    listItems = []
  }

  lines.forEach((line) => {
    const trimmed = line.trim()
    if (!trimmed) {
      flushParagraph()
      flushList()
      return
    }

    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      flushParagraph()
      listItems.push(trimmed.slice(2).trim())
      return
    }

    if (trimmed.startsWith('## ')) {
      flushParagraph()
      flushList()
      blocks.push(`<h3>${renderInlineMarkdown(trimmed.slice(3).trim())}</h3>`)
      return
    }

    if (trimmed.startsWith('# ')) {
      flushParagraph()
      flushList()
      blocks.push(`<h2>${renderInlineMarkdown(trimmed.slice(2).trim())}</h2>`)
      return
    }

    paragraph.push(trimmed)
  })

  flushParagraph()
  flushList()
  return blocks.join('')
}

function formatHeroImage(hero) {
  return resolveAssetUrl(hero.image_url || hero.image || '')
}

function createHeroDraft(hero) {
  return {
    hero_id: String(hero.hero_id),
    name: hero.name,
    slug: hero.slug || '',
    image_url: formatHeroImage(hero),
    description: '',
    streamers: [],
    builds_meta: [],
    loaded: false,
    loading: null,
    loadError: false,
    saving: false,
    dirty: {
      description: false,
      streamers: false,
      builds: false,
    },
  }
}

function cloneStreamers(items) {
  return items.map((item, index) => ({
    id: item.id ?? null,
    twitch_login: String(item.twitch_login ?? '').trim().toLowerCase(),
    display_name: String(item.display_name ?? '').trim(),
    sort_order: Number(item.sort_order ?? (index + 1) * 100),
    is_active: Boolean(item.is_active ?? true),
  }))
}

function cloneBuildsMeta(items) {
  return items.map((item, index) => ({
    build_id: Number(item.build_id),
    build_name: String(item.build_name ?? ''),
    author_name: String(item.author_name ?? ''),
    sort_order: Number(item.sort_order ?? (index + 1) * 100),
    is_active: Boolean(item.is_active ?? true),
  }))
}

function applyHeroPayload(draft, payload) {
  draft.name = payload.name ?? draft.name
  draft.description = String(payload.description ?? '')
  draft.streamers = cloneStreamers(payload.streamers ?? [])
  draft.builds_meta = cloneBuildsMeta(payload.builds_meta ?? [])
  draft.loaded = true
  SECTION_KEYS.forEach((key) => {
    draft.dirty[key] = false
  })
}

function normalizeHeroesPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new ApiError(200, '', '')
  }

  const items = Object.entries(payload).map(([heroId, item]) => ({
    hero_id: String(heroId),
    name: item?.name ?? `Hero ${heroId}`,
    slug: item?.slug ?? '',
    image_url: item?.image_url ?? item?.image ?? '',
  }))

  items.sort((left, right) => left.name.localeCompare(right.name, 'de'))
  return items
}

function ensureSequentialStreamerSort(streamers) {
  streamers.forEach((streamer, index) => {
    streamer.sort_order = (index + 1) * 100
  })
}

function isHeroDirty(draft) {
  return SECTION_KEYS.some((key) => draft.dirty[key])
}

function currentHero() {
  if (!state.selectedHeroId) {
    return null
  }

  return state.heroDrafts.get(state.selectedHeroId) ?? null
}

function filteredHeroes() {
  const term = state.heroSearch.trim().toLowerCase()
  if (!term) {
    return state.heroes
  }

  return state.heroes.filter((hero) => hero.name.toLowerCase().includes(term))
}

function updatePreview() {
  const textarea = document.getElementById('hero-description')
  const preview = document.getElementById('hero-description-preview')
  if (!textarea || !preview) {
    return
  }

  preview.innerHTML = renderMarkdown(textarea.value)
}

function syncDirtyMarker() {
  const marker = document.querySelector('.hero-summary-dirty')
  const draft = currentHero()
  if (marker && draft) marker.hidden = !isHeroDirty(draft)
}

function renderCatalogFailure(container) {
  container.innerHTML = `
    <div class="surface state-panel is-error" role="alert">
      <p>Die Heldenliste konnte nicht geladen werden.</p>
      <button id="heroes-retry" class="button button-primary" type="button">Erneut versuchen</button>
    </div>
  `
  container.querySelector('#heroes-retry').addEventListener('click', (event) => {
    event.currentTarget.disabled = true
    loadHeroes()
  })
}

function renderHeroList() {
  syncDirtyMarker()
  const container = document.getElementById('hero-list')
  const count = document.getElementById('hero-count')
  const heroes = filteredHeroes()

  container.innerHTML = ''

  if (state.catalog !== 'ready') {
    count.textContent = ''
    if (state.catalog === 'failed') renderCatalogFailure(container)
    return
  }

  count.textContent = `${heroes.length} / ${state.heroes.length}`

  if (!heroes.length) {
    container.innerHTML = `<p class="empty-state">${state.heroes.length ? 'Kein Held passt zur Suche.' : 'Noch keine Helden vorhanden.'}</p>`
    return
  }

  const fragment = document.createDocumentFragment()

  heroes.forEach((hero) => {
    const draft = state.heroDrafts.get(hero.hero_id)
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'hero-list-item'
    button.classList.toggle('is-active', hero.hero_id === state.wantedHeroId)
    button.setAttribute('aria-pressed', String(hero.hero_id === state.wantedHeroId))
    button.dataset.heroId = hero.hero_id

    const image = document.createElement('img')
    image.className = 'hero-avatar'
    image.src = formatHeroImage(hero) || `${ASSET_BASE}/favicon.svg`
    image.alt = ''
    image.loading = 'lazy'
    image.decoding = 'async'
    image.onerror = () => {
      image.style.visibility = 'hidden'
    }

    const copy = document.createElement('div')
    copy.className = 'hero-list-copy'

    const name = document.createElement('span')
    name.className = 'hero-list-name'
    name.textContent = hero.name

    const meta = document.createElement('span')
    meta.className = 'hero-list-meta'
    meta.textContent =
      draft && isHeroDirty(draft) ? 'Ungespeicherte Änderungen' : weekSummary(state.overview.data, hero.hero_id)

    copy.append(name, meta)
    button.append(image, copy)

    if (draft && isHeroDirty(draft)) {
      const dirtyDot = document.createElement('span')
      dirtyDot.className = 'dirty-dot'
      dirtyDot.setAttribute('aria-hidden', 'true')
      button.append(dirtyDot)
    }

    button.addEventListener('click', () => {
      selectHero(hero.hero_id)
    })

    fragment.append(button)
  })

  container.append(fragment)
}

function renderBuildList(draft) {
  if (!draft.builds_meta.length) {
    return '<p class="surface-note">Keine Builds vorhanden.</p>'
  }

  return draft.builds_meta
    .map(
      (build, index) => `
        <article class="build-row" data-build-index="${index}">
          <div class="build-copy">
            <div class="build-title-row">
              <strong>${escapeHtml(build.build_name || `Build ${build.build_id}`)}</strong>
              <span class="build-id">#${build.build_id}</span>
            </div>
            <p class="build-author">${escapeHtml(build.author_name || 'Unbekannter Autor')}</p>
          </div>
          <div class="build-controls">
            <label class="toggle-field">
              <span>Aktiv</span>
              <input type="checkbox" class="build-active-toggle" ${build.is_active ? 'checked' : ''} />
            </label>
            <label class="field compact-field">
              <span class="field-label">Reihenfolge</span>
              <input
                class="field-input build-sort-input"
                type="number"
                min="0"
                step="1"
                value="${build.sort_order}"
                inputmode="numeric"
              />
            </label>
          </div>
        </article>
      `,
    )
    .join('')
}

function renderStreamerList(draft) {
  if (!draft.streamers.length) {
    return '<p class="surface-note">Noch keine Streamer hinterlegt.</p>'
  }

  return draft.streamers
    .map(
      (streamer, index) => `
        <article class="streamer-row" data-streamer-index="${index}" draggable="true">
          <button class="drag-handle" type="button" aria-label="Zum Sortieren ziehen">≡</button>
          <div class="streamer-fields">
            <label class="field compact-field">
              <span class="field-label">Twitch-Login</span>
              <input
                class="field-input streamer-login-input"
                type="text"
                value="${escapeHtml(streamer.twitch_login)}"
                placeholder="kennkan"
                autocomplete="off"
              />
            </label>
            <label class="field compact-field">
              <span class="field-label">Anzeigename</span>
              <input
                class="field-input streamer-display-input"
                type="text"
                value="${escapeHtml(streamer.display_name)}"
                placeholder="KennKan"
                autocomplete="off"
              />
            </label>
          </div>
          <div class="streamer-actions">
            <label class="toggle-field">
              <span>Aktiv</span>
              <input type="checkbox" class="streamer-active-toggle" ${streamer.is_active ? 'checked' : ''} />
            </label>
            <button class="button button-ghost streamer-delete-btn" type="button">Entfernen</button>
          </div>
        </article>
      `,
    )
    .join('')
}

function heroLoadFailure(draft) {
  return `
    <div class="surface state-panel is-error" role="alert">
      <h2 id="hero-editor-title" tabindex="-1">${escapeHtml(draft.name)}</h2>
      <p>Die Daten zu diesem Helden konnten nicht geladen werden. Bearbeiten ist erst danach möglich.</p>
      <button id="hero-retry-btn" class="button button-primary" type="button">Erneut versuchen</button>
    </div>
  `
}

function renderHeroEditor() {
  const container = document.getElementById('hero-editor')
  const draft = currentHero()

  if (!draft) {
    container.innerHTML = state.catalog === 'ready' ? '<div class="surface empty-state">Kein Held ausgewählt.</div>' : ''
    return
  }

  if (!draft.loaded) {
    container.innerHTML = heroLoadFailure(draft)
    document.getElementById('hero-retry-btn')?.addEventListener('click', () => {
      selectHero(draft.hero_id)
    })
    return
  }

  const summary = weekSummary(state.overview.data, draft.hero_id)

  container.innerHTML = `
    <div class="surface hero-summary">
      <div class="hero-summary-main">
        <img class="hero-summary-image" src="${escapeHtml(draft.image_url || `${ASSET_BASE}/favicon.svg`)}" alt="" />
        <div>
          <h2 id="hero-editor-title" tabindex="-1">${escapeHtml(draft.name)}</h2>
          <p class="hero-summary-meta">${escapeHtml(summary)}</p>
          <p class="hero-summary-dirty" ${isHeroDirty(draft) ? '' : 'hidden'}>Ungespeicherte Änderungen</p>
        </div>
      </div>
      <button id="hero-save-btn" class="button button-primary" type="button" ${
        draft.saving ? 'disabled' : ''
      }>
        ${draft.saving ? 'Speichert…' : 'Speichern'}
      </button>
    </div>

    <section class="surface">
      <div class="panel-heading">
        <h3>Beschreibung</h3>
        <button
          id="hero-preview-toggle"
          class="button button-ghost"
          type="button"
          aria-pressed="${state.heroPreviewEnabled ? 'true' : 'false'}"
        >
          ${state.heroPreviewEnabled ? 'Vorschau ausblenden' : 'Vorschau zeigen'}
        </button>
      </div>
      <label class="field">
        <span class="field-label">Beschreibungstext (Markdown)</span>
        <textarea id="hero-description" class="field-input field-textarea" rows="8">${escapeHtml(draft.description)}</textarea>
      </label>
      <div id="hero-description-preview" class="markdown-preview" ${
        state.heroPreviewEnabled ? '' : 'hidden'
      }></div>
    </section>

    <section class="surface">
      <div class="panel-heading">
        <h3>Builds</h3>
      </div>
      <p class="section-copy">
        Neue Builds kommen aus dem Build-Bot. Hier legst du nur fest, welche sichtbar sind und in welcher Reihenfolge.
      </p>
      <div id="build-list" class="stack-list">${renderBuildList(draft)}</div>
    </section>

    <section class="surface">
      <div class="panel-heading">
        <h3>Streamer</h3>
        <button id="add-streamer-btn" class="button button-secondary" type="button">Streamer hinzufügen</button>
      </div>
      <p class="section-copy">Zum Sortieren eine Zeile an die gewünschte Stelle ziehen.</p>
      <div id="streamer-list" class="stack-list">${renderStreamerList(draft)}</div>
    </section>
  `

  const image = container.querySelector('.hero-summary-image')
  if (image instanceof HTMLImageElement) {
    image.onerror = () => {
      image.onerror = null
      image.src = `${ASSET_BASE}/favicon.svg`
    }
  }

  bindHeroEditorEvents(draft)
  updatePreview()
}

function bindHeroEditorEvents(draft) {
  const description = document.getElementById('hero-description')
  const previewToggle = document.getElementById('hero-preview-toggle')
  const saveButton = document.getElementById('hero-save-btn')
  const addStreamerButton = document.getElementById('add-streamer-btn')

  description?.addEventListener('input', (event) => {
    draft.description = event.currentTarget.value
    draft.dirty.description = true
    updatePreview()
    renderHeroList()
  })

  previewToggle?.addEventListener('click', () => {
    state.heroPreviewEnabled = !state.heroPreviewEnabled
    renderHeroEditor()
  })

  saveButton?.addEventListener('click', () => {
    saveCurrentHero()
  })

  addStreamerButton?.addEventListener('click', () => {
    draft.streamers.push({
      id: null,
      twitch_login: '',
      display_name: '',
      sort_order: (draft.streamers.length + 1) * 100,
      is_active: true,
    })
    draft.dirty.streamers = true
    renderHeroList()
    renderHeroEditor()
  })

  bindBuildEvents(draft)
  bindStreamerEvents(draft)
}

function bindBuildEvents(draft) {
  const buildList = document.getElementById('build-list')

  buildList?.querySelectorAll('.build-row').forEach((row) => {
    const index = Number(row.dataset.buildIndex)
    const build = draft.builds_meta[index]
    if (!build) {
      return
    }

    row.querySelector('.build-active-toggle')?.addEventListener('change', (event) => {
      build.is_active = event.currentTarget.checked
      draft.dirty.builds = true
      renderHeroList()
    })

    row.querySelector('.build-sort-input')?.addEventListener('input', (event) => {
      const nextValue = Number(event.currentTarget.value)
      build.sort_order = Number.isFinite(nextValue) ? nextValue : 0
      draft.dirty.builds = true
      renderHeroList()
    })
  })
}

function bindStreamerEvents(draft) {
  const streamerList = document.getElementById('streamer-list')
  let draggedIndex = null

  streamerList?.querySelectorAll('.streamer-row').forEach((row) => {
    const index = Number(row.dataset.streamerIndex)
    const streamer = draft.streamers[index]
    if (!streamer) {
      return
    }

    row.querySelector('.streamer-login-input')?.addEventListener('input', (event) => {
      streamer.twitch_login = event.currentTarget.value.trim().toLowerCase()
      draft.dirty.streamers = true
      renderHeroList()
    })

    row.querySelector('.streamer-display-input')?.addEventListener('input', (event) => {
      streamer.display_name = event.currentTarget.value
      draft.dirty.streamers = true
      renderHeroList()
    })

    row.querySelector('.streamer-active-toggle')?.addEventListener('change', (event) => {
      streamer.is_active = event.currentTarget.checked
      draft.dirty.streamers = true
      renderHeroList()
    })

    row.querySelector('.streamer-delete-btn')?.addEventListener('click', () => {
      draft.streamers.splice(index, 1)
      ensureSequentialStreamerSort(draft.streamers)
      draft.dirty.streamers = true
      renderHeroList()
      renderHeroEditor()
    })

    row.addEventListener('dragstart', () => {
      draggedIndex = index
      row.classList.add('is-dragging')
    })

    row.addEventListener('dragend', () => {
      draggedIndex = null
      row.classList.remove('is-dragging')
      streamerList
        ?.querySelectorAll('.streamer-row')
        .forEach((item) => item.classList.remove('is-drop-target'))
    })

    row.addEventListener('dragover', (event) => {
      event.preventDefault()
      if (draggedIndex === null || draggedIndex === index) {
        return
      }
      row.classList.add('is-drop-target')
    })

    row.addEventListener('dragleave', () => {
      row.classList.remove('is-drop-target')
    })

    row.addEventListener('drop', (event) => {
      event.preventDefault()
      row.classList.remove('is-drop-target')
      if (draggedIndex === null || draggedIndex === index) {
        return
      }

      const [moved] = draft.streamers.splice(draggedIndex, 1)
      draft.streamers.splice(index, 0, moved)
      ensureSequentialStreamerSort(draft.streamers)
      draft.dirty.streamers = true
      renderHeroList()
      renderHeroEditor()
    })
  })
}

function renderTabs() {
  document.querySelectorAll('.tab-button').forEach((button) => {
    const isActive = button.dataset.tab === state.activeTab
    button.classList.toggle('is-active', isActive)
    if (isActive) button.setAttribute('aria-current', 'page')
    else button.removeAttribute('aria-current')
  })

  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.hidden = panel.id !== `tab-panel-${state.activeTab}`
  })

  const page = PAGES[state.activeTab]
  document.getElementById('page-title').textContent = page.title
  document.getElementById('page-subtitle').textContent = page.subtitle
}

function openTab(tab) {
  state.activeTab = tab
  renderTabs()
  window.scrollTo({ top: 0 })
}

function openPatchSetting() {
  openTab('settings')
  const date = document.getElementById('settings-patch-date')
  const field = date.disabled ? document.getElementById('settings-patch-auto') : date
  field.scrollIntoView({ block: 'center' })
  field.focus({ preventScroll: true })
}

async function openHero(heroId) {
  openTab('heroes')
  if (state.catalog !== 'ready') {
    return
  }
  state.heroSearch = ''
  document.getElementById('hero-search').value = ''
  if (!state.heroDrafts.has(heroId)) {
    renderHeroList()
    showToast('Dieser Held fehlt in der Heldenliste', true)
    return
  }
  await selectHero(heroId)
  if (state.selectedHeroId === heroId) {
    document.getElementById('hero-editor-title')?.focus()
  }
}

function renderOverviewPanel() {
  const root = document.getElementById('overview')
  const focused = root.contains(document.activeElement) ? document.activeElement : null
  renderOverview(root, state.overview, state.table)
  if (focused?.id) {
    document.getElementById(focused.id)?.focus({ preventScroll: true })
  }
}

function bindOverviewEvents() {
  const root = document.getElementById('overview')

  root.addEventListener('click', (event) => {
    const target = event.target.closest('[data-action]')
    if (!target) {
      return
    }

    const { action } = target.dataset
    if (action === 'open-hero') openHero(target.dataset.heroId)
    else if (action === 'open-heroes') openTab('heroes')
    else if (action === 'open-refresh') {
      openTab('settings')
      document.getElementById('refresh-now-btn').focus()
    } else if (action === 'open-patch') openPatchSetting()
    else if (action === 'reload-overview') {
      target.disabled = true
      loadOverview()
    }
    else if (action === 'sort') {
      toggleSort(state.table, target.dataset.key)
      renderHeroTable(root, state.overview.data, state.table)
      root.querySelector(`[data-action="sort"][data-key="${state.table.key}"]`)?.focus()
    } else if (action === 'order') {
      state.table.descending = !state.table.descending
      renderHeroTable(root, state.overview.data, state.table)
    }
  })

  root.addEventListener('input', (event) => {
    if (event.target.id !== 'table-search') {
      return
    }
    state.table.search = event.target.value
    renderHeroTable(root, state.overview.data, state.table)
  })

  root.addEventListener('change', (event) => {
    if (event.target.id !== 'table-sort') {
      return
    }
    toggleSort(state.table, event.target.value)
    renderHeroTable(root, state.overview.data, state.table)
  })
}

function unixToDateInput(unixSeconds) {
  return unixSeconds ? formatDateInput(Number(unixSeconds)) : ''
}

function dateInputToUnix(dateString) {
  if (!dateString) {
    return null
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString)
  if (!match) {
    return null
  }

  const year = Number(match[1])
  const month = Number(match[2]) - 1
  const day = Number(match[3])
  return Math.floor(Date.UTC(year, month, day) / 1000)
}

function settingsValues(payload) {
  return {
    s_plus_min: String(payload.thresholds.s_plus_min ?? ''),
    s_min: String(payload.thresholds.s_min ?? ''),
    a_min: String(payload.thresholds.a_min ?? ''),
    b_min: String(payload.thresholds.b_min ?? ''),
    min_matches: String(payload.min_matches ?? ''),
    refresh_interval_seconds: String(payload.refresh_interval_seconds ?? ''),
    auto_patch: payload.patch_override_unix == null,
    patch_date: unixToDateInput(payload.patch_override_unix),
    description_text: String(payload.description_text ?? ''),
  }
}

function bindStaticEvents() {
  document.getElementById('gate-retry').addEventListener('click', () => {
    window.location.reload()
  })

  document.querySelectorAll('.tab-button').forEach((button) => {
    button.addEventListener('click', () => {
      openTab(button.dataset.tab)
    })
  })

  bindOverviewEvents()

  document.getElementById('settings-retry').addEventListener('click', (event) => {
    event.currentTarget.disabled = true
    loadSettings()
  })

  document.getElementById('hero-search').addEventListener('input', (event) => {
    state.heroSearch = event.currentTarget.value
    renderHeroList()
  })

  document
    .getElementById('settings-form')
    .addEventListener('input', syncSettingsDraftFromForm)

  document.getElementById('settings-form').addEventListener('submit', async (event) => {
    event.preventDefault()
    await saveSettings()
  })

  document.getElementById('refresh-now-btn').addEventListener('click', async () => {
    await triggerRefresh()
  })
}

function readSettingsField(key) {
  const element = document.getElementById(SETTINGS_FIELDS[key])
  return element.type === 'checkbox' ? element.checked : element.value
}

function writeSettingsField(key, value) {
  const element = document.getElementById(SETTINGS_FIELDS[key])
  if (element.type === 'checkbox') element.checked = value
  else if (element.value !== value) element.value = value
}

function syncSettingsDraftFromForm() {
  if (!state.settingsDraft) {
    return
  }

  Object.keys(SETTINGS_FIELDS).forEach((key) => {
    state.settingsDraft[key] = readSettingsField(key)
  })
  renderSettingsState()
}

function renderSettings() {
  Object.keys(SETTINGS_FIELDS).forEach((key) => writeSettingsField(key, state.settingsDraft[key]))
  renderSettingsState()
}

function renderSettingsState() {
  document.getElementById('settings-patch-date').disabled = state.settingsDraft.auto_patch
  document.getElementById('settings-dirty').hidden = Object.keys(SETTINGS_FIELDS).every(
    (key) => state.settingsDraft[key] === state.settingsSaved[key],
  )
  validateSettings()
}

function showFieldError(id, message) {
  const element = document.getElementById(id)
  element.hidden = !message
  element.textContent = message
  return !message
}

function isWholeNumber(value, minimum) {
  const number = Number(value)
  return value.trim() !== '' && Number.isSafeInteger(number) && number >= minimum
}

function thresholdError({ s_plus_min, s_min, a_min, b_min }) {
  const values = [s_plus_min, s_min, a_min, b_min]
  if (values.some((value) => value.trim() === '')) {
    return 'Bitte alle vier Grenzen eintragen.'
  }
  const descending = values.every((value, index) => index === 0 || Number(values[index - 1]) > Number(value))
  return descending ? '' : 'Die Grenzen müssen absteigen: S+ ist höher als S, S höher als A, A höher als B.'
}

function validateSettings() {
  const draft = state.settingsDraft
  const results = [
    showFieldError('settings-threshold-error', thresholdError(draft)),
    showFieldError(
      'settings-patch-error',
      draft.auto_patch || dateInputToUnix(draft.patch_date) !== null ? '' : 'Bitte ein gültiges Patch-Datum eintragen.',
    ),
    showFieldError(
      'settings-min-matches-error',
      isWholeNumber(draft.min_matches, 0) ? '' : 'Bitte eine ganze Zahl ab 0 eintragen.',
    ),
    showFieldError(
      'settings-refresh-error',
      isWholeNumber(draft.refresh_interval_seconds, 1) ? '' : 'Bitte ganze Sekunden ab 1 eintragen.',
    ),
  ]
  const isValid = results.every(Boolean)
  updateSettingsButtons(isValid)
  return isValid
}

function updateSettingsButtons(isValid = state.settingsDraft ? validateSettings() : false) {
  const saveButton = document.getElementById('settings-save-btn')
  const refreshButton = document.getElementById('refresh-now-btn')
  const spinner = refreshButton.querySelector('.spinner')

  saveButton.disabled = state.isSavingSettings || !isValid
  saveButton.textContent = state.isSavingSettings ? 'Speichert…' : 'Speichern'

  refreshButton.disabled = state.isRefreshing
  spinner.classList.toggle('is-visible', state.isRefreshing)
}

async function loadOverview() {
  const request = ++state.overviewRequest
  let overview
  try {
    const data = await api('/api/admin/overview')
    if (!Array.isArray(data.heroes)) {
      throw new ApiError(200, '', '')
    }
    overview = { status: 'ready', data }
  } catch (error) {
    overview = { status: 'failed', data: null }
    handleSessionError(error)
  }

  if (request !== state.overviewRequest) {
    return
  }

  state.overview = overview
  if (overview.data && !overview.data.week_available && state.table.key === 'week') {
    state.table.key = 'patch'
  }
  renderOverviewPanel()
  renderHeroList()
  const summary = document.querySelector('.hero-summary-meta')
  if (summary) summary.textContent = weekSummary(state.overview.data, state.selectedHeroId)
}

async function loadHeroes() {
  let heroes
  try {
    heroes = normalizeHeroesPayload(await api('/api/heroes'))
  } catch (error) {
    state.catalog = 'failed'
    handleSessionError(error)
    renderHeroList()
    renderHeroEditor()
    return
  }

  state.catalog = 'ready'
  state.heroes = heroes
  state.heroDrafts = new Map(heroes.map((hero) => [hero.hero_id, createHeroDraft(hero)]))
  renderHeroList()
  renderHeroEditor()
  if (heroes.length) {
    await selectHero(heroes[0].hero_id)
  }
}

async function loadSettings() {
  const status = document.getElementById('settings-status')
  const form = document.getElementById('settings-form')
  const retry = document.getElementById('settings-retry')

  try {
    const payload = await api('/api/admin/settings')
    if (!payload.thresholds) {
      throw new ApiError(200, '', '')
    }
    state.settingsSaved = settingsValues(payload)
    state.settingsDraft = { ...state.settingsSaved }
  } catch (error) {
    status.hidden = false
    retry.disabled = false
    handleSessionError(error)
    return
  }

  status.hidden = true
  form.hidden = false
  renderSettings()
}

async function fetchHeroDetails(draft) {
  draft.loadError = false
  try {
    const payload = await api(`/api/admin/hero/${encodeURIComponent(draft.hero_id)}`)
    const hero = payload.hero ?? payload
    if (!Array.isArray(hero.streamers) || !Array.isArray(hero.builds_meta)) {
      throw new ApiError(200, '', '')
    }
    applyHeroPayload(draft, hero)
  } catch (error) {
    draft.loadError = true
    handleSessionError(error)
  }
}

function loadHeroDetails(draft) {
  draft.loading ??= fetchHeroDetails(draft).finally(() => {
    draft.loading = null
  })
  return draft.loading
}

function lockEditor(locked) {
  const editor = document.getElementById('hero-editor')
  editor.inert = locked
  editor.classList.toggle('is-locked', locked)
  editor.setAttribute('aria-busy', String(locked))
}

function showHero(heroId) {
  state.selectedHeroId = heroId
  lockEditor(false)
  renderHeroList()
  renderHeroEditor()
}

async function selectHero(heroId) {
  const draft = state.heroDrafts.get(heroId)
  if (!draft) {
    return
  }

  state.wantedHeroId = heroId
  if (draft.loaded) {
    showHero(heroId)
    return
  }

  lockEditor(true)
  renderHeroList()
  await loadHeroDetails(draft)
  if (state.wantedHeroId === heroId) {
    showHero(heroId)
  }
}

function buildHeroSavePayload(draft) {
  const payload = {}

  if (draft.dirty.description) {
    payload.description = draft.description
  }

  if (draft.dirty.streamers) {
    ensureSequentialStreamerSort(draft.streamers)
    payload.streamers = draft.streamers.map((item) => ({
      twitch_login: item.twitch_login,
      display_name: item.display_name || item.twitch_login,
      sort_order: Number(item.sort_order || 100),
      is_active: Boolean(item.is_active),
    }))
  }

  if (draft.dirty.builds) {
    payload.builds_meta = draft.builds_meta.map((item) => ({
      build_id: Number(item.build_id),
      sort_order: Number(item.sort_order || 0),
      is_active: Boolean(item.is_active),
    }))
  }

  return payload
}

function validateHeroBeforeSave(draft) {
  if (draft.dirty.streamers) {
    const invalidStreamer = draft.streamers.find((item) => !item.twitch_login.trim())
    if (invalidStreamer) {
      showToast('Jeder Streamer braucht einen Twitch-Login', true)
      return false
    }
  }

  return true
}

function replaceList(listId, html) {
  const list = document.getElementById(listId)
  const focused = list.contains(document.activeElement) ? document.activeElement : null
  const row = focused?.closest('article')
  const rowIndex = row ? [...list.children].indexOf(row) : -1
  const selector = focused ? `.${[...focused.classList].join('.')}` : ''
  list.innerHTML = html
  if (rowIndex >= 0) {
    list.children[rowIndex]?.querySelector(selector)?.focus({ preventScroll: true })
  }
}

function applyServerSection(draft, key, hero, isShown) {
  if (key === 'description') {
    const description = String(hero.description ?? '')
    if (description === draft.description) return
    draft.description = description
    if (isShown) {
      document.getElementById('hero-description').value = description
      updatePreview()
    }
  } else if (key === 'streamers') {
    const streamers = cloneStreamers(hero.streamers)
    if (renderStreamerList(draft) === renderStreamerList({ streamers })) return
    draft.streamers = streamers
    if (isShown) {
      replaceList('streamer-list', renderStreamerList(draft))
      bindStreamerEvents(draft)
    }
  } else {
    const builds = cloneBuildsMeta(hero.builds_meta)
    if (renderBuildList(draft) === renderBuildList({ builds_meta: builds })) return
    draft.builds_meta = builds
    if (isShown) {
      replaceList('build-list', renderBuildList(draft))
      bindBuildEvents(draft)
    }
  }
}

function sectionValue(draft, key) {
  return JSON.stringify(key === 'builds' ? draft.builds_meta : draft[key])
}

function applySaveResult(draft, sent, hero) {
  const isShown = state.selectedHeroId === draft.hero_id
  const complete = Array.isArray(hero?.streamers) && Array.isArray(hero?.builds_meta)

  SECTION_KEYS.forEach((key) => {
    const unchanged = key in sent ? sent[key] === sectionValue(draft, key) : !draft.dirty[key]
    if (!unchanged) return
    draft.dirty[key] = false
    if (complete) applyServerSection(draft, key, hero, isShown)
  })
}

function renderSaveState(draft) {
  renderHeroList()
  const button = document.getElementById('hero-save-btn')
  if (!button || state.selectedHeroId !== draft.hero_id) return
  button.disabled = draft.saving
  button.textContent = draft.saving ? 'Speichert…' : 'Speichern'
}

async function saveCurrentHero() {
  const draft = currentHero()
  if (!draft?.loaded || draft.saving) {
    return
  }

  if (!validateHeroBeforeSave(draft)) {
    return
  }

  const payload = buildHeroSavePayload(draft)
  if (!Object.keys(payload).length) {
    showToast('Es gibt nichts zu speichern')
    return
  }

  const sent = Object.fromEntries(
    SECTION_KEYS.filter((key) => draft.dirty[key]).map((key) => [key, sectionValue(draft, key)]),
  )
  draft.saving = true
  renderSaveState(draft)

  try {
    const result = await api(`/api/admin/hero/${encodeURIComponent(draft.hero_id)}`, {
      method: 'PUT',
      body: payload,
    })
    applySaveResult(draft, sent, result?.hero)
    showToast('Gespeichert')
    loadOverview()
  } catch (error) {
    if (!handleSessionError(error)) {
      const prefix = state.selectedHeroId === draft.hero_id ? '' : `${draft.name}: `
      showToast(`${prefix}Speichern fehlgeschlagen`, true)
    }
  } finally {
    draft.saving = false
    renderSaveState(draft)
  }
}

async function saveSettings() {
  if (state.isSavingSettings || !validateSettings()) {
    return
  }

  state.isSavingSettings = true
  updateSettingsButtons()

  const sent = { ...state.settingsDraft }
  const payload = {
    thresholds: {
      s_plus_min: Number(sent.s_plus_min),
      s_min: Number(sent.s_min),
      a_min: Number(sent.a_min),
      b_min: Number(sent.b_min),
    },
    min_matches: Number(sent.min_matches),
    refresh_interval_seconds: Number(sent.refresh_interval_seconds),
    patch_override_unix: sent.auto_patch ? null : dateInputToUnix(sent.patch_date),
    description_text: sent.description_text,
  }

  try {
    const result = await api('/api/admin/settings', { method: 'PUT', body: payload })
    state.settingsSaved = result?.thresholds ? settingsValues(result) : sent
    Object.keys(SETTINGS_FIELDS).forEach((key) => {
      if (state.settingsDraft[key] !== sent[key]) return
      state.settingsDraft[key] = state.settingsSaved[key]
      writeSettingsField(key, state.settingsSaved[key])
    })
    showToast('Gespeichert')
    loadOverview()
  } catch (error) {
    if (!handleSessionError(error)) {
      showToast('Speichern fehlgeschlagen', true)
    }
  } finally {
    state.isSavingSettings = false
    renderSettingsState()
  }
}

async function triggerRefresh() {
  if (state.isRefreshing) {
    return
  }

  state.isRefreshing = true
  updateSettingsButtons()

  try {
    await api('/api/admin/refresh', { method: 'POST' })
    showToast('Daten wurden aktualisiert')
    loadOverview()
  } catch (error) {
    if (!handleSessionError(error)) {
      showToast('Aktualisierung fehlgeschlagen', true)
    }
  } finally {
    state.isRefreshing = false
    updateSettingsButtons()
  }
}

function showSessionFailure(error) {
  if (error.isAgent) {
    const expired = error.status === 401
    showGate(expired ? 'Agenten-Sitzung ungültig' : 'Agenten-Sitzung nicht verfügbar', error.message, {
      agentExit: true,
      retry: !expired,
    })
  } else if (error.status === 401) {
    showLogin(false)
  } else {
    showGate('Gerade nicht erreichbar', 'Die Anmeldung konnte nicht geprüft werden. Versuche es gleich noch einmal.', {
      retry: true,
    })
  }
}

async function start() {
  bindStaticEvents()
  const session = api('/api/admin/me')
  const parts = Promise.allSettled([loadOverview(), loadHeroes(), loadSettings()])

  try {
    state.user = await session
  } catch (error) {
    showSessionFailure(error)
    return
  }

  await parts
  state.booting = false
  document.getElementById('admin-user').textContent = state.user.username || String(state.user.id)
  renderTabs()
  showScreen('app-shell')
  if (state.bootSessionError) {
    handleSessionError(state.bootSessionError)
  }
}

start()
