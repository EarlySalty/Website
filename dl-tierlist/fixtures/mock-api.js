import { createReadStream, existsSync, readdirSync, statSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const brandRoot = fileURLToPath(new URL('../../dl-brand', import.meta.url))
const titleCase = (slug) => slug.replace(/(^|_)(\w)/g, (_, gap, letter) => `${gap ? ' ' : ''}${letter.toUpperCase()}`)
const catalog = Object.fromEntries(
  readdirSync(join(root, 'public/heroes'))
    .filter((file) => file.endsWith('.png'))
    .sort()
    .map((file, index) => {
      const slug = file.slice(0, -'.png'.length)
      return [String(index + 1), { name: titleCase(slug), slug, image_url: `/heroes/${file}` }]
    }),
)
const TYPES = {
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
}
const NOW = () => Math.floor(Date.now() / 1000)
const DAY = 86400

const tierFor = (winrate, matches) => {
  if (matches < 500) return null
  if (winrate >= 52) return 'S+'
  if (winrate >= 50) return 'S'
  if (winrate >= 48) return 'A'
  if (winrate >= 46) return 'B'
  return 'C'
}

const round = (value) => Math.round(value * 100) / 100

function overviewHero([id, hero], index, weekAvailable) {
  const patchWinrate = round(44 + ((index * 37) % 101) / 10)
  const patchMatches = index === 3 ? 180 : 4000 + ((index * 911) % 9000)
  const weekMatches = index === 3 ? 90 : 900 + ((index * 577) % 3000)
  const weekWinrate = round(patchWinrate + (((index * 13) % 17) - 8) / 4)
  const previousWinrate = round(patchWinrate + (((index * 7) % 11) - 5) / 5)
  return {
    hero_id: Number(id),
    name: hero.name,
    slug: hero.slug,
    image_url: hero.image_url,
    patch_winrate: patchWinrate,
    patch_matches: patchMatches,
    patch_tier: tierFor(patchWinrate, patchMatches),
    week_winrate: weekAvailable ? weekWinrate : null,
    week_matches: weekAvailable ? weekMatches : null,
    week_tier: weekAvailable ? tierFor(weekWinrate, weekMatches) : null,
    previous_week_winrate: weekAvailable ? previousWinrate : null,
    previous_week_matches: weekAvailable ? 1000 + ((index * 431) % 2800) : null,
    builds_active: index % 11 === 2 ? 0 : 1 + (index % 4),
    upvotes: (index * 5) % 23,
    downvotes: (index * 3) % 7,
    has_description: index % 3 !== 0,
    streamers_active: index % 4 === 0 ? 0 : 1 + (index % 2),
  }
}

const day = (month, date) => Date.UTC(2026, month, date, 18) / 1000

function skippedPosts(scenario) {
  if (scenario === 'skipped-none') return []
  if (scenario === 'skipped-unknown') return null
  return [
    { title: 'Erfundenes <b>Street Brawl</b> Wochenende', unix: day(11, 18) },
    { title: 'Erfundenes Winterereignis mit einem sehr langen Titel zum Testen des Umbruchs', unix: day(11, 4) },
  ]
}

function overview(scenario) {
  const weekAvailable = scenario !== 'week-missing'
  const entries = scenario === 'empty' ? [] : Object.entries(catalog)
  return {
    bucket: 'all',
    generated_at: NOW(),
    patch: { id: '2026-11-30', unix: day(10, 30), manual: false, skipped: skippedPosts(scenario) },
    refresh: {
      last_at: NOW() - (scenario === 'overdue' || scenario === 'ok' ? 3 * DAY : 3600),
      interval_seconds: 28800,
      overdue: scenario === 'overdue' || scenario === 'ok',
    },
    thresholds: { s_plus_min: 52, s_min: 50, a_min: 48, b_min: 46 },
    min_matches: 500,
    week: { from: NOW() - 7 * DAY, to: NOW() },
    previous_week: { from: NOW() - 14 * DAY, to: NOW() - 7 * DAY },
    week_available: weekAvailable,
    heroes: entries.map((entry, index) => overviewHero(entry, index, weekAvailable)),
  }
}

const heroDetails = new Map()

function heroDetail(id) {
  const hero = catalog[id]
  if (!hero) return null
  if (!heroDetails.has(id)) {
    heroDetails.set(id, {
      hero_id: Number(id),
      name: hero.name,
      description: 'Erfundener **Beispieltext** für die Vorschau.\n\n- erster Punkt\n- zweiter Punkt',
      builds_meta: [
        { build_id: 1001, build_name: 'Beispiel Frontline', author_name: 'Testautor', is_active: true, sort_order: 100 },
        { build_id: 1002, build_name: 'Beispiel abgeschaltet', author_name: 'Testautorin', is_active: false, sort_order: 200 },
      ],
      streamers: [
        { id: 1, twitch_login: 'beispiel_eins', display_name: 'Beispiel Eins', sort_order: 100, is_active: true },
        { id: 2, twitch_login: 'beispiel_zwei', display_name: 'Beispiel Zwei', sort_order: 200, is_active: true },
        { id: 3, twitch_login: 'beispiel_pause', display_name: 'Beispiel Pause', sort_order: 300, is_active: false },
      ],
    })
  }
  return heroDetails.get(id)
}

let settings = {
  thresholds: { s_plus_min: 52, s_min: 50, a_min: 48, b_min: 46 },
  min_matches: 500,
  refresh_interval_seconds: 28800,
  patch_override_unix: null,
  description_text: 'Erfundener Text über der Tierliste.',
}

function send(response, status, body) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json')
  response.end(JSON.stringify(body))
}

const refusal = (response, status, error, message) => send(response, status, { error, message, detail: message })

function readBody(request) {
  return new Promise((resolve, reject) => {
    let raw = ''
    request.on('data', (chunk) => {
      raw += chunk
    })
    request.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : null)
      } catch (error) {
        reject(error)
      }
    })
  })
}

function serveBrand(path, response) {
  const file = normalize(join(brandRoot, path))
  if (!file.startsWith(brandRoot) || !existsSync(file) || !statSync(file).isFile()) return false
  response.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream')
  createReadStream(file).pipe(response)
  return true
}

function scenarioOf(request) {
  try {
    return new URL(request.headers.referer).searchParams.get('fixture') ?? 'ok'
  } catch {
    return 'ok'
  }
}

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))

const failedOnce = new Set()

const FAIL_ONCE = {
  'fail-once-me': (path) => path === '/api/admin/me',
  'fail-once-overview': (path) => path === '/api/admin/overview',
  'fail-once-heroes': (path) => path === '/api/heroes',
  'fail-once-settings': (path) => path === '/api/admin/settings',
  'fail-once-hero': (path) => path.startsWith('/api/admin/hero/'),
}

function failsNow(scenario, path) {
  if (path === '/api/admin/me' && scenario !== 'fail-once-me') failedOnce.clear()
  if (!FAIL_ONCE[scenario]?.(path) || failedOnce.has(scenario)) return false
  failedOnce.add(scenario)
  return true
}

const PATCH_ID = new Date(day(10, 30) * 1000).toISOString()

function publicHistory() {
  const heroes = Object.keys(catalog).slice(0, 12)
  return {
    bucket: 'all',
    snapshots: [0, 1, 2].map((age) => ({
      snapshot_id: 30 - age,
      fetched_at: NOW() - age * DAY,
      patch_id: age === 2 ? null : PATCH_ID,
      heroes: heroes.map((id, index) => {
        const wr = 54 - index - (index % 5 === 0 ? age : 0)
        return { hero_id: Number(id), wr, tier: tierFor(wr, 1000) }
      }),
    })),
  }
}

function publicTierlist() {
  const heroes = Object.entries(catalog).map(([id, hero], index) => {
    const wr = round(44 + ((index * 37) % 101) / 10)
    return { ...hero, hero_id: Number(id), wr, wr_change: 0.4, matches: 4000, tier: tierFor(wr, 4000), description: '', builds: [], streamers: [] }
  })
  return {
    bucket: 'all',
    patch_id: PATCH_ID,
    patch_unix: day(10, 30),
    last_updated: NOW() - 3600,
    description: '',
    thresholds: { s_plus_min: 52, s_min: 50, a_min: 48, b_min: 46 },
    min_matches: 500,
    tiers: ['S+', 'S', 'A', 'B', 'C'].map((key) => ({ key, heroes: heroes.filter((hero) => hero.tier === key) })),
  }
}

function handlePublic(response, path, scenario) {
  const history = path.endsWith('/history')
  if (scenario === 'public-failed') return refusal(response, 400, 'invalid_bucket', 'Ungültiger Bucket.')
  if (scenario === 'public-slow') return wait(8000).then(() => refusal(response, 404, 'not_found', 'Nicht gefunden.'))
  if (scenario === 'public-offline') return refusal(response, 503, 'unavailable', 'Nicht erreichbar.')
  if (scenario === 'public-empty') return send(response, 200, history ? { snapshots: [] } : { tiers: [] })
  if (scenario === 'public-bare') {
    const tiers = ['S+', 'S', 'A', 'B', 'C'].map((key) => ({ key, heroes: [] }))
    return send(response, 200, history ? { snapshots: [{ patch_id: 'x', snapshot_id: 1, fetched_at: NOW(), heroes: [] }] } : { tiers })
  }
  return send(response, 200, history ? publicHistory() : publicTierlist())
}

async function handleApi(request, response, path) {
  const scenario = scenarioOf(request)
  const write = request.method !== 'GET'
  const body = write ? await readBody(request) : null
  if (write) console.log(`[fixture] ${request.method} ${path} ${JSON.stringify(body)}`)

  if (scenario === 'signed-out') return refusal(response, 401, 'unauthorized', 'Nicht angemeldet.')
  if (scenario === 'agent-invalid') {
    return refusal(response, 401, 'agent_session_invalid', 'Die Agenten-Sitzung ist abgelaufen oder ungültig.')
  }
  if (write && scenario === 'agent') {
    return refusal(response, 403, 'agent_action_blocked', 'Diese Aktion ist in Agenten-Sitzungen gesperrt.')
  }
  if (write && scenario === 'expired') return refusal(response, 401, 'unauthorized', 'Nicht angemeldet.')

  if (failsNow(scenario, path)) return refusal(response, 500, 'internal_error', 'Interner Serverfehler.')
  if (path === '/api/admin/me') return send(response, 200, { id: 1, username: 'Testkonto' })
  if (scenario === 'hang-heroes' && path === '/api/heroes') return undefined
  if (scenario === 'slow-hero' && !write && path.startsWith('/api/admin/hero/')) await wait(4000)
  if ((scenario === 'slow-save' || scenario === 'save-failed' || scenario === 'save-no-hero') && write) await wait(8000)
  if (scenario === 'save-failed' && write) return refusal(response, 500, 'internal_error', 'Interner Serverfehler.')
  if (path === '/api/heroes') return send(response, 200, scenario === 'empty' ? {} : catalog)
  if (path === '/api/admin/overview') {
    if (scenario === 'slow') await new Promise((resolve) => setTimeout(resolve, 60000))
    if (scenario === 'failed') return refusal(response, 500, 'internal_error', 'Interner Serverfehler.')
    return send(response, 200, overview(scenario))
  }
  if (path === '/api/admin/settings') {
    if (request.method === 'PUT') settings = { ...settings, ...body }
    return send(response, 200, settings)
  }
  if (path === '/api/admin/refresh') return send(response, 200, { ok: true })

  const heroId = /^\/api\/admin\/hero\/(\d+)$/.exec(path)?.[1]
  const detail = heroId && heroDetail(heroId)
  if (!detail) return refusal(response, 404, 'hero_not_found', 'Hero nicht gefunden.')
  if (request.method === 'PUT') {
    if ('description' in body) detail.description = body.description
    if ('streamers' in body) detail.streamers = body.streamers.map((item, index) => ({ id: index + 1, ...item }))
    for (const change of body.builds_meta ?? []) {
      Object.assign(detail.builds_meta.find((build) => build.build_id === change.build_id) ?? {}, change)
    }
    return send(response, 200, scenario === 'save-no-hero' ? { ok: true } : { ok: true, hero: detail })
  }
  return send(response, 200, detail)
}

export function fixtureApi() {
  return {
    name: 'tierlist-fixtures',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = request.url.split('?')[0]
        const brand = /^(?:\/builds)?\/brand\/(.+)$/.exec(path)?.[1]
        if (brand && serveBrand(brand, response)) return
        const open = /^\/builds(\/api\/tierlist(?:\/history)?)$/.exec(path)?.[1]
        if (open) return handlePublic(response, open, scenarioOf(request))
        const api = /^\/builds(\/api\/(?:admin\/.*|heroes))$/.exec(path)?.[1]
        if (!api) return next()
        handleApi(request, response, api).catch(next)
      })
    },
  }
}
