import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

const source = (await readFile(new URL('../src/patch.js', import.meta.url), 'utf8'))
  .replace(/^import .*$/gm, '')

function dashboard() {
  const pending = []
  const context = vm.createContext({
    Intl, URL, URLSearchParams, AbortController,
    console: { warn() {}, error() {} },
    document: {
      documentElement: { classList: { add() {} } },
      querySelectorAll: () => [],
      querySelector: () => null,
      getElementById: () => null,
      addEventListener() {},
    },
    window: {
      location: { pathname: '/patch/' },
      matchMedia: () => ({ matches: true }),
      setTimeout, clearTimeout,
    },
    fetch: (url, options) => new Promise((resolve, reject) => {
      pending.push({ url, options, resolve: (body) => resolve({ ok: true, json: async () => body }), reject })
    }),
  })
  vm.runInContext(source, context)
  vm.runInContext("state.loading = false; state.timelineAvailable = true; state.entities = [{ entity_type: 'hero', entity_name: 'Shiv' }]; state.selectedEntityKey = 'hero:shiv'", context)
  return { pending, run: (code) => vm.runInContext(code, context) }
}

const event = (id) => ({ id, patch_id: 'patch-a', entity_type: 'hero', entity_name: 'Shiv' })

test('overview initialization does not override a filter selected while loading', () => {
  const { run } = dashboard()
  run("state.selectedEntityKey = ''; state.filters.entityType = 'item'; primeSelection()")
  assert.equal(run('state.selectedEntityKey'), '')
  run("state.filters.entityType = 'all'; state.filters.search = 'damage'; primeSelection()")
  assert.equal(run('state.selectedEntityKey'), '')
})

test('patch-notes fallback rerenders filter and patch changes without fetching events', async () => {
  const { pending, run } = dashboard()
  run(`
    state.timelineAvailable = false
    applyPatchNotesFallback({ patches: [{ id: 'patch-a', title: 'Patch A', translated_content: '- Change' }] })
    window.track = { innerHTML: '', querySelectorAll: () => [] }
    window.feed = { innerHTML: '', setAttribute() {}, querySelector: () => null }
    document.getElementById = (id) => ({ 'timeline-track': window.track, 'event-feed': window.feed })[id] || null
    render()
  `)
  const fallbackFeed = run('window.feed.innerHTML')
  assert.match(fallbackFeed, /class="panel-empty"/)
  run("state.filters.source = 'steam'; window.feed.innerHTML = ''")
  await run('loadEvents()')
  assert.equal(run('window.feed.innerHTML'), fallbackFeed)
  assert.doesNotMatch(run('window.track.innerHTML'), /is-selected/)
  run("state.selectedPatchId = 'patch-a'")
  await run('loadEvents()')
  assert.match(run('window.track.innerHTML'), /class="timeline-bar is-selected"[^>]*data-patch-id="patch-a"/)
  assert.equal(pending.length, 0)
  assert.equal(run('state.eventsLoading'), false)
})

test('selection loads 20 events and appends the next 50 with the same filters', async () => {
  const { pending, run } = dashboard()
  const first = run('loadEvents()')
  const firstParams = new URL(pending[0].url, 'http://localhost').searchParams
  assert.equal(firstParams.get('limit'), '20')
  assert.equal(firstParams.get('entity'), 'Shiv')
  assert.equal(firstParams.get('entity_type'), 'hero')
  pending[0].resolve({ events: Array.from({ length: 20 }, (_, i) => event(i)), next_offset: 20 })
  await first
  const next = run('loadEvents(true)')
  const nextParams = new URL(pending[1].url, 'http://localhost').searchParams
  assert.equal(nextParams.get('limit'), '50')
  assert.equal(nextParams.get('offset'), '20')
  pending[1].resolve({ events: Array.from({ length: 50 }, (_, i) => event(i + 20)), next_offset: 70 })
  await next
  assert.equal(run('state.events.length'), 70)
  assert.equal(run('state.nextOffset'), 70)
})

test('lines of the Brain read in German, with their hero and without raw type names', async () => {
  const { pending, run } = dashboard()
  run(`
    window.feed = { innerHTML: '', setAttribute() {}, querySelector: () => null }
    window.panel = { innerHTML: '' }
    document.getElementById = (id) => ({ 'event-feed': window.feed, 'detail-panel': window.panel })[id] || null
  `)
  const loading = run('loadEvents()')
  const line = { patch_id: '8', entity_type: 'hero', entity_name: 'Shiv', source_kind: 'other' }
  pending[0].resolve({
    events: [
      { ...line, id: '8-1-1', entity_type: 'ability', ability_name: 'Bloodletting', change_type: 'changed', line_text: 'Bloodletting line' },
      { ...line, id: '8-2-1', change_type: null, line_text: 'Line without type' },
      { ...line, id: '8-3-1', change_type: 'toString', line_text: 'Line with an unknown type' },
      { ...line, id: '8-4-1', entity_type: 'general', entity_name: 'General', change_type: 'rename', line_text: 'General line' },
    ],
    next_offset: null,
  })
  await loading
  const feed = run('window.feed.innerHTML')
  const panel = run('window.panel.innerHTML')
  assert.match(feed, /<strong>Shiv · Bloodletting<\/strong>\s*<p>Bloodletting line<\/p>/)
  assert.match(feed, /is-none">Ohne Einordnung</)
  assert.match(feed, /is-unknown">Sonstiges</)
  assert.match(feed, /is-rename">Umbenannt</)
  assert.match(feed, /<strong>Allgemein<\/strong>/)
  assert.match(feed, /<span>Andere<\/span>/)
  assert.match(panel, /<strong>Bloodletting<\/strong>\s*<p>Bloodletting line<\/p>/)
  assert.doesNotMatch(feed + panel, /undefined|null|Patch change/)
})

test('every filter button has a German label for its badge or entity', async () => {
  const { run } = dashboard()
  const page = await readFile(new URL('../index.html', import.meta.url), 'utf8')
  const buttons = (name) => [...page.matchAll(new RegExp(`data-${name}-filter="([^"]+)"`, 'g'))].map((match) => match[1])
  assert.deepEqual(buttons('change').sort(), [...run('Object.keys(CHANGE_LABELS)')].sort())
  assert.deepEqual([...buttons('entity'), 'general'].sort(), [...run('Object.keys(ENTITY_LABELS)')].sort())
})

test('a changed selection cancels the old request and rejects its stale response', async () => {
  const { pending, run } = dashboard()
  const old = run('loadEvents()')
  run("state.selectedEntityKey = ''; state.filters.search = 'damage'")
  const current = run('loadEvents()')
  assert.equal(pending[0].options.signal.aborted, true)
  const params = new URL(pending[1].url, 'http://localhost').searchParams
  assert.equal(params.get('search'), 'damage')
  assert.equal(params.has('entity'), false)
  pending[1].resolve({ events: [event('new')], next_offset: null })
  await current
  pending[0].resolve({ events: [event('stale')], next_offset: 20 })
  await old
  assert.equal(run('state.events[0].id'), 'new')
  assert.equal(run('state.nextOffset'), null)
  assert.equal(run('state.eventsLoading'), false)
})

test('failed pagination preserves loaded rows and the retry offset', async () => {
  const { pending, run } = dashboard()
  const first = run('loadEvents()')
  pending[0].resolve({ events: [event(1)], next_offset: 1 })
  await first
  run("document.activeElement = { hasAttribute: () => true }; window.focusRestored = false; document.querySelector = () => ({ hasAttribute: () => true, focus: () => { window.focusRestored = true } })")
  const next = run('loadEvents(true)')
  assert.equal(run('state.eventsLoading'), true)
  await run('loadEvents(true)')
  assert.equal(pending.length, 2)
  pending[1].reject(new Error('network unavailable'))
  await next
  assert.equal(run('state.events.length'), 1)
  assert.equal(run('state.nextOffset'), 1)
  assert.equal(run('Boolean(state.eventsError)'), true)
  assert.equal(run('window.focusRestored'), true)
})

test('503 refusal on dashboard retries with growing pauses and restores every element on success', async () => {
  const scheduled = []
  let nextTimer = 1
  const pending = []
  const contentContainer = { hidden: false }
  let overlay = null
  const dashboardEl = {
    querySelector: (selector) => {
      if (selector.includes('not([data-dashboard-error])')) return contentContainer
      if (selector === '[data-dashboard-error]') return overlay
      return null
    },
    prepend: (el) => { overlay = el },
  }
  const statusEl = { textContent: '' }
  const titleEl = { textContent: '' }
  const metaEl = { textContent: '' }
  const linkEl = { hidden: true, href: '' }
  const countEl = { textContent: '', setAttribute() {} }
  const feedEl = { innerHTML: '', setAttribute() {}, querySelector: () => null }
  const elements = {
    'patch-dashboard': dashboardEl,
    'data-status': statusEl,
    'latest-patch-title': titleEl,
    'latest-patch-meta': metaEl,
    'latest-patch-link': linkEl,
    'event-count': countEl,
    'event-feed': feedEl,
  }
  const context = vm.createContext({
    Intl, URL, URLSearchParams, AbortController,
    console: { warn() {}, error() {} },
    document: {
      documentElement: { classList: { add() {} } },
      querySelectorAll: () => [],
      querySelector: () => null,
      getElementById: (id) => elements[id] || null,
      createElement: () => ({
        className: '',
        innerHTML: '',
        setAttribute() {},
        remove() { overlay = null },
      }),
      addEventListener() {},
    },
    window: {
      location: { pathname: '/patch/' },
      matchMedia: () => ({ matches: true }),
      setTimeout: (fn, delay) => {
        const id = nextTimer++
        scheduled.push({ id, fn, delay, cleared: false })
        return id
      },
      clearTimeout: (id) => {
        const entry = scheduled.find((item) => item.id === id)
        if (entry) entry.cleared = true
      },
    },
    fetch: (url) => new Promise((resolve) => {
      pending.push({
        url,
        reply: (status, body) => resolve({ ok: status >= 200 && status < 300, status, json: async () => body }),
      })
    }),
  })
  vm.runInContext(source, context)

  const first = vm.runInContext('loadDashboard()', context)
  pending.shift().reply(503, {
    error: 'agent_session_unavailable',
    message: 'Die Agenten-Sitzung kann gerade nicht geprüft werden.',
  })
  await first

  assert.equal(statusEl.textContent, 'Agenten-Sitzung')
  assert.equal(titleEl.textContent, '')
  assert.equal(contentContainer.hidden, true)
  assert.match(overlay.innerHTML, /Die Agenten-Sitzung kann gerade nicht geprüft werden\./)
  const retry1 = scheduled.find((item) => !item.cleared && item.delay === 2000)
  assert.ok(retry1)

  const second = retry1.fn()
  pending.shift().reply(503, {
    error: 'agent_session_unavailable',
    message: 'Die Agenten-Sitzung kann gerade nicht geprüft werden.',
  })
  await second

  const retry2 = scheduled.find((item) => !item.cleared && item.delay === 5000)
  assert.ok(retry2)

  const interrupted = retry2.fn()
  pending.shift().reply(500, {})
  await new Promise((resolve) => setTimeout(resolve, 0))
  pending.shift().reply(500, {})
  await interrupted
  const retry3 = scheduled.find((item) => !item.cleared && item.delay === 10000)
  assert.ok(retry3)

  const fallbackRun = retry3.fn()
  pending.shift().reply(500, {})
  await new Promise((resolve) => setTimeout(resolve, 0))
  pending.shift().reply(200, { patches: [{ id: 'n1', title: 'Notizen 1', posted_at: '2026-12-01' }] })
  await fallbackRun
  assert.equal(overlay, null)
  assert.equal(titleEl.textContent, 'Notizen 1')

  const refusedAgain = scheduled.find((item) => !item.cleared && item.delay === 15000 && item.id > retry3.id)
  const refusedRun = refusedAgain.fn()
  pending.shift().reply(503, {
    error: 'agent_session_unavailable',
    message: 'Die Agenten-Sitzung kann gerade nicht geprüft werden.',
  })
  await refusedRun
  assert.match(overlay.innerHTML, /Die Agenten-Sitzung kann gerade nicht geprüft werden\./)
  assert.equal(contentContainer.hidden, false)
  assert.equal(titleEl.textContent, 'Notizen 1')

  const recovering = scheduled.find((item) => !item.cleared && item.delay === 30000 && item.id > refusedAgain.id)
  const recoveringRun = recovering.fn()
  pending.shift().reply(500, {})
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.match(pending[0].url, /patch-notes/)
  pending.shift().reply(200, { patches: [{ id: 'n1', title: 'Notizen 1', posted_at: '2026-12-01' }] })
  await recoveringRun
  assert.equal(overlay, null)

  const last = scheduled.find((item) => !item.cleared && item.delay === 30000 && item.id > recovering.id)
  const third = last.fn()
  pending.shift().reply(200, {
    summary: { total_events: 12, total_patches: 1, named_entities: 1, value_events: 2 },
    patches: [{ patch_id: 'p1', title: 'Patch 1.0', url: 'https://example.test/p1', posted_at: '2026-12-01', event_count: 12 }],
    entities: [{ entity_type: 'hero', entity_name: 'Shiv', event_count: 12 }],
  })
  await third

  assert.equal(statusEl.textContent, 'Patchdaten geladen')
  assert.equal(titleEl.textContent, 'Patch 1.0')
  assert.equal(linkEl.hidden, false)
  assert.equal(contentContainer.hidden, false)
  assert.equal(overlay, null)

  pending.shift().reply(503, {
    error: 'agent_session_unavailable',
    message: 'Die Agenten-Sitzung kann gerade nicht geprüft werden.',
  })
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(countEl.textContent, '-')
  assert.doesNotMatch(countEl.textContent, /0 Änderungen/)
  const eventRetry = scheduled.find((item) => !item.cleared && item.delay === 2000 && item.id > last.id)
  assert.ok(eventRetry)

  const eventInterrupted = eventRetry.fn()
  pending.shift().reply(502, {})
  await eventInterrupted
  const eventRetry2 = scheduled.find((item) => !item.cleared && item.delay === 5000 && item.id > eventRetry.id)
  assert.ok(eventRetry2)

  const eventSecond = eventRetry2.fn()
  pending.shift().reply(401, {
    error: 'agent_session_invalid',
    message: 'Die Agenten-Sitzung ist abgelaufen oder ungültig.',
  })
  await eventSecond
  const extraEventRetry = scheduled.find((item) => !item.cleared && item.id > eventRetry2.id && item.delay >= 2000)
  assert.equal(extraEventRetry, undefined)
})
