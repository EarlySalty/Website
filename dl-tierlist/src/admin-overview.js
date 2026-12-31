import { escapeHtml, resolveAssetUrl } from './admin-util.js'
import { createDateFormat } from './shared.js'

const NO_DATA = 'keine Daten'
const MOVER_COUNT = 5
const COLUMNS = [
  { key: 'name', label: 'Held' },
  { key: 'week', label: '7 Tage' },
  { key: 'patch', label: 'Seit Patch' },
  { key: 'change', label: 'Veränderung' },
  { key: 'matches', label: 'Gespielt' },
  { key: 'builds', label: 'Builds' },
  { key: 'votes', label: 'Stimmen' },
]

const countFormat = new Intl.NumberFormat('de-DE')
const rateFormat = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const dateTimeFormat = createDateFormat({
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})
const timeFormat = createDateFormat({ hour: '2-digit', minute: '2-digit' })
const dayFormat = createDateFormat({
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value)
const formatCount = (value) => (isNumber(value) ? countFormat.format(value) : NO_DATA)
const formatRate = (value) => (isNumber(value) ? `${rateFormat.format(value)} %` : NO_DATA)
const formatUnix = (formatter, unix) => (isNumber(unix) && unix > 0 ? formatter.format(unix * 1000) : NO_DATA)
const heroCount = (count) => (count === 1 ? '1 Held' : `${countFormat.format(count)} Helden`)

function formatSigned(value, format) {
  if (!isNumber(value)) return NO_DATA
  const sign = value > 0 ? '+' : value < 0 ? '−' : '±'
  return `${sign}${format.format(Math.abs(value))}`
}

function formatInterval(seconds) {
  if (!isNumber(seconds) || seconds <= 0) return ''
  if (seconds % 3600 === 0) return seconds === 3600 ? 'jede Stunde' : `alle ${seconds / 3600} Stunden`
  if (seconds < 60) return seconds === 1 ? 'jede Sekunde' : `alle ${seconds} Sekunden`
  const minutes = Math.round(seconds / 60)
  return minutes === 1 ? 'jede Minute' : `alle ${countFormat.format(minutes)} Minuten`
}

function winrateChange(hero) {
  if (!isNumber(hero.week_winrate) || !isNumber(hero.previous_week_winrate)) return null
  return Math.round((hero.week_winrate - hero.previous_week_winrate) * 100) / 100
}

function tiersDiffer(hero) {
  return Boolean(hero.patch_tier && hero.week_tier && hero.patch_tier !== hero.week_tier)
}

export function weekSummary(data, heroId) {
  const hero = data?.heroes.find((item) => String(item.hero_id) === String(heroId))
  if (!hero) return ''
  if (!isNumber(hero.week_winrate)) return '7 Tage: keine Daten'
  const tier = hero.week_tier ? `Stufe ${hero.week_tier}` : 'ohne Stufe'
  return `7 Tage: ${tier}, ${formatRate(hero.week_winrate)}`
}

export function createTableState() {
  return { key: 'week', descending: true, search: '' }
}

export function toggleSort(table, key) {
  if (table.key === key) {
    table.descending = !table.descending
    return
  }
  table.key = key
  table.descending = key !== 'name'
}

function sortValue(hero, key) {
  if (key === 'week') return hero.week_winrate
  if (key === 'patch') return hero.patch_winrate
  if (key === 'change') return winrateChange(hero)
  if (key === 'matches') return hero.week_matches ?? hero.patch_matches
  if (key === 'builds') return hero.builds_active
  if (key === 'votes') {
    return isNumber(hero.upvotes) && isNumber(hero.downvotes) ? hero.upvotes - hero.downvotes : null
  }
  return null
}

function sortHeroes(heroes, table) {
  const direction = table.descending ? -1 : 1
  const byName = (left, right) => left.name.localeCompare(right.name, 'de')

  return [...heroes].sort((left, right) => {
    if (table.key === 'name') return byName(left, right) * direction
    const a = sortValue(left, table.key)
    const b = sortValue(right, table.key)
    if (!isNumber(a) || !isNumber(b)) {
      if (isNumber(a)) return -1
      if (isNumber(b)) return 1
      return byName(left, right)
    }
    return a === b ? byName(left, right) : (a - b) * direction
  })
}

function heroImage(hero) {
  const url = resolveAssetUrl(hero.image_url)
  return url
    ? `<img src="${escapeHtml(url)}" alt="" width="40" height="40" loading="lazy" decoding="async" />`
    : '<span class="portrait-fallback" aria-hidden="true"></span>'
}

function tierBadge(tier) {
  if (!tier) return '<span class="tier tier-none">ohne Stufe</span>'
  const slug = String(tier).toLowerCase().replace('+', '-plus')
  return `<span class="tier tier-${escapeHtml(slug)}"><span class="sr-only">Stufe </span>${escapeHtml(tier)}</span>`
}

function tierCell(tier, winrate) {
  if (!isNumber(winrate)) return `<span class="no-data">${NO_DATA}</span>`
  return `<span class="tier-value">${tierBadge(tier)}<span>${formatRate(winrate)}</span></span>`
}

function deltaText(value) {
  if (!isNumber(value)) return `<span class="no-data">${NO_DATA}</span>`
  const tone = value > 0 ? 'is-up' : value < 0 ? 'is-down' : ''
  return `<span class="delta ${tone}">${formatSigned(value, rateFormat)}</span>`
}

function tableRow(hero) {
  return `
    <tr>
      <th scope="row">
        <button class="hero-link" type="button" data-action="open-hero" data-hero-id="${escapeHtml(hero.hero_id)}">
          ${heroImage(hero)}<span>${escapeHtml(hero.name)}</span>
        </button>
      </th>
      <td data-label="7 Tage">
        ${tierCell(hero.week_tier, hero.week_winrate)}
        ${tiersDiffer(hero) ? '<span class="differs">Stufe anders als seit Patch</span>' : ''}
      </td>
      <td data-label="Seit Patch">${tierCell(hero.patch_tier, hero.patch_winrate)}</td>
      <td data-label="Veränderung">${deltaText(winrateChange(hero))}</td>
      <td data-label="Gespielt">
        <span>${formatCount(hero.week_matches)}</span>
        <small>seit Patch ${formatCount(hero.patch_matches)}</small>
      </td>
      <td data-label="Builds">${formatCount(hero.builds_active)}</td>
      <td data-label="Stimmen">
        <span>${formatCount(hero.upvotes)} dafür</span>
        <small>${formatCount(hero.downvotes)} dagegen</small>
      </td>
    </tr>
  `
}

function tableHead(table) {
  return COLUMNS.map(({ key, label }) => {
    const active = table.key === key
    const order = active ? (table.descending ? 'descending' : 'ascending') : 'none'
    const arrow = active ? (table.descending ? '▼' : '▲') : ''
    return `
      <th scope="col" aria-sort="${order}">
        <button type="button" data-action="sort" data-key="${key}">
          ${label}<span class="sort-arrow" aria-hidden="true">${arrow}</span>
        </button>
      </th>
    `
  }).join('')
}

export function renderHeroTable(root, data, table) {
  const container = root.querySelector('#hero-table')
  if (!container) return

  const select = root.querySelector('#table-sort')
  const order = root.querySelector('#table-order')
  if (select) select.value = table.key
  if (order) order.textContent = table.descending ? 'Absteigend' : 'Aufsteigend'

  const term = table.search.trim().toLowerCase()
  const heroes = data.heroes.filter((hero) => hero.name.toLowerCase().includes(term))

  if (!heroes.length) {
    const message = data.heroes.length ? 'Kein Held passt zur Suche.' : 'Noch keine Helden vorhanden.'
    container.innerHTML = `<p class="empty-state">${message}</p>`
    return
  }

  container.innerHTML = `
    <table class="hero-table">
      <caption class="sr-only">Alle Helden mit Werten der letzten 7 Tage und seit dem Patch</caption>
      <thead><tr>${tableHead(table)}</tr></thead>
      <tbody>${sortHeroes(heroes, table).map(tableRow).join('')}</tbody>
    </table>
  `
}

function chip(hero, detail = '') {
  return `
    <button class="chip" type="button" data-action="open-hero" data-hero-id="${escapeHtml(hero.hero_id)}">
      ${escapeHtml(hero.name)}${detail ? `<span>${escapeHtml(detail)}</span>` : ''}
    </button>
  `
}

function attentionEntries(data) {
  const entries = []

  if (data.refresh?.overdue) {
    entries.push({
      count: '!',
      title: 'Die Daten sind überfällig',
      body: `
        <p>Letzte Aktualisierung: ${formatUnix(dateTimeFormat, data.refresh.last_at)}</p>
        <button class="chip" type="button" data-action="open-refresh">Zur Aktualisierung</button>
      `,
    })
  }

  const withoutBuild = data.heroes.filter((hero) => hero.builds_active === 0)
  if (withoutBuild.length) {
    entries.push({
      count: withoutBuild.length,
      title: 'Helden ohne aktiven Build',
      body: `<div class="chips">${withoutBuild.map((hero) => chip(hero)).join('')}</div>`,
    })
  }

  const differing = data.week_available ? data.heroes.filter(tiersDiffer) : []
  if (differing.length) {
    entries.push({
      count: differing.length,
      title: 'Stufe weicht in den letzten 7 Tagen ab',
      body: `<div class="chips">${differing
        .map((hero) => chip(hero, `seit Patch ${hero.patch_tier}, 7 Tage ${hero.week_tier}`))
        .join('')}</div>`,
    })
  }

  return entries
}

function quietLine(data) {
  const withoutDescription = data.heroes.filter((hero) => hero.has_description === false).length
  const withoutStreamer = data.heroes.filter((hero) => hero.streamers_active === 0).length
  if (!withoutDescription && !withoutStreamer) return ''
  return `
    <p class="quiet-line">
      <span>Ohne Beschreibung: ${heroCount(withoutDescription)}. Ohne Streamer: ${heroCount(withoutStreamer)}.</span>
      <button class="link-button" type="button" data-action="open-heroes">Zu den Helden</button>
    </p>
  `
}

function attentionSection(data) {
  const entries = attentionEntries(data)
  let idle = ''
  if (!data.heroes.length) idle = '<p class="paper-note">Noch keine Heldendaten vorhanden.</p>'
  else if (!entries.length && data.week_available) idle = '<p class="paper-note">Gerade nichts zu tun.</p>'

  const warning = data.week_available
    ? ''
    : '<p class="paper-note">Die Werte der letzten 7 Tage fehlen gerade. Ob Stufen abweichen, lässt sich nicht prüfen.</p>'

  return `
    <section class="paper" aria-labelledby="attention-title">
      <header class="paper-head">
        <h2 id="attention-title">Was braucht mich jetzt?</h2>
        ${entries.length ? `<span class="tape">${entries.length} offen</span>` : ''}
      </header>
      ${warning}
      ${idle}
      <ul class="attention-list">
        ${entries
          .map(
            (entry) => `
              <li>
                <span class="attention-count">${entry.count}</span>
                <div><h3>${entry.title}</h3>${entry.body}</div>
              </li>
            `,
          )
          .join('')}
      </ul>
      ${quietLine(data)}
      <footer class="paper-foot">
        <span>Stand ${formatUnix(timeFormat, data.generated_at)}</span>
        <button class="link-button" type="button" data-action="reload-overview">Neu laden</button>
      </footer>
    </section>
  `
}

function statCard(label, value, ...details) {
  return `
    <div class="stat">
      <dt>${label}</dt>
      <dd>
        <strong>${value}</strong>
        ${details.filter(Boolean).map((detail) => `<span>${detail}</span>`).join('')}
      </dd>
    </div>
  `
}

function playedCard(data) {
  const sum = (key) => {
    const values = data.heroes.map((hero) => hero[key]).filter(isNumber)
    return data.week_available && values.length ? values.reduce((total, value) => total + value, 0) : null
  }
  const current = sum('week_matches')
  const previous = sum('previous_week_matches')
  const delta =
    isNumber(current) && isNumber(previous)
      ? `${formatSigned(current - previous, countFormat)} gegenüber der Woche davor (${formatCount(previous)})`
      : ''

  return statCard(
    'Gespielte Helden, 7 Tage',
    formatCount(current),
    delta,
    'Summe über alle Helden, keine Zahl der Spiele.',
  )
}

function stateSection(data) {
  const patch = data.patch ?? {}
  const refresh = data.refresh ?? {}
  const next =
    isNumber(refresh.last_at) && isNumber(refresh.interval_seconds)
      ? refresh.last_at + refresh.interval_seconds
      : null
  let patchSource = ''
  if (isNumber(patch.unix)) patchSource = patch.manual ? 'Von Hand gesetzt' : 'Automatisch erkannt'

  return `
    <section aria-labelledby="state-title">
      <h2 id="state-title">Stand der Daten</h2>
      <dl class="stats">
        ${statCard(
          'Patch',
          formatUnix(dayFormat, patch.unix),
          patchSource,
        )}
        ${statCard('Letzte Aktualisierung', formatUnix(dateTimeFormat, refresh.last_at))}
        ${statCard(
          'Nächste Aktualisierung',
          refresh.overdue ? 'Überfällig' : formatUnix(dateTimeFormat, next),
          formatInterval(refresh.interval_seconds),
        )}
        ${statCard('Helden', formatCount(data.heroes.length))}
        ${playedCard(data)}
      </dl>
    </section>
  `
}

function appendSkippedPosts(root, posts) {
  const stats = root.querySelector('.stats')
  if (!stats || !Array.isArray(posts) || !posts.length) return

  const note = document.createElement('div')
  const intro = document.createElement('p')
  const list = document.createElement('ul')
  const button = document.createElement('button')
  note.className = 'skipped-posts'
  intro.textContent = 'Neuere Beiträge, die nicht als Spielpatch zählen:'
  for (const post of posts) {
    const item = document.createElement('li')
    item.textContent = `${post.title} (${formatUnix(dayFormat, post.unix)})`
    list.append(item)
  }
  button.type = 'button'
  button.className = 'link-button'
  button.dataset.action = 'open-patch'
  button.textContent = 'Patch-Datum von Hand setzen'
  note.append(intro, list, button)
  stats.after(note)
}

function moverList(title, heroes, largest) {
  const rows = heroes
    .map(({ hero, change }) => {
      const share = Math.round((Math.abs(change) / largest) * 100)
      return `
        <li>
          <button class="mover" type="button" data-action="open-hero" data-hero-id="${escapeHtml(hero.hero_id)}">
            ${heroImage(hero)}
            <span class="mover-name">${escapeHtml(hero.name)}</span>
            ${deltaText(change)}
            <span class="mover-bar ${change > 0 ? 'is-up' : 'is-down'}" style="width:${share}%" aria-hidden="true"></span>
          </button>
        </li>
      `
    })
    .join('')

  return `
    <div class="panel">
      <h3>${title}</h3>
      ${rows ? `<ol class="mover-list">${rows}</ol>` : `<p class="empty-state">Keine ${title}.</p>`}
    </div>
  `
}

function moverSection(data) {
  const heading = '<h2 id="movers-title">Wer steigt, wer fällt</h2>'
  if (!data.week_available) {
    return `
      <section aria-labelledby="movers-title">
        ${heading}
        <p class="panel empty-state">Die Werte der letzten 7 Tage fehlen gerade.</p>
      </section>
    `
  }

  const minimum = data.min_matches ?? 0
  const ranked = data.heroes
    .filter((hero) => hero.week_matches >= minimum && hero.previous_week_matches >= minimum)
    .map((hero) => ({ hero, change: winrateChange(hero) }))
    .filter((entry) => isNumber(entry.change) && entry.change !== 0)
    .sort((left, right) => right.change - left.change)
  const gainers = ranked.filter((entry) => entry.change > 0).slice(0, MOVER_COUNT)
  const losers = ranked
    .filter((entry) => entry.change < 0)
    .reverse()
    .slice(0, MOVER_COUNT)
  const largest = Math.max(0.01, ...[...gainers, ...losers].map((entry) => Math.abs(entry.change)))

  return `
    <section aria-labelledby="movers-title">
      ${heading}
      <p class="section-copy">
        Siegquote der letzten 7 Tage (${formatUnix(dayFormat, data.week?.from)} bis ${formatUnix(dayFormat, data.week?.to)})
        gegen die Woche davor, in Prozentpunkten. Nur Helden mit mindestens ${formatCount(minimum)} Spielen in beiden Wochen.
      </p>
      <div class="mover-grid">
        ${moverList('Gewinner', gainers, largest)}
        ${moverList('Verlierer', losers, largest)}
      </div>
    </section>
  `
}

function tableSection(table) {
  const options = COLUMNS.map(({ key, label }) => `<option value="${key}">${label}</option>`).join('')
  return `
    <section aria-labelledby="table-title">
      <h2 id="table-title">Alle Helden</h2>
      <p class="section-copy">
        Die öffentliche Tierliste nutzt die Werte seit dem Patch.
        Veränderung: Siegquote der letzten 7 Tage gegen die Woche davor, in Prozentpunkten.
      </p>
      <div class="table-tools">
        <label class="field">
          <span class="field-label">Held suchen</span>
          <input id="table-search" class="field-input" type="search" autocomplete="off" value="${escapeHtml(table.search)}" />
        </label>
        <label class="field table-sort-field">
          <span class="field-label">Sortieren nach</span>
          <select id="table-sort" class="field-input">${options}</select>
        </label>
        <button id="table-order" class="button button-ghost" type="button" data-action="order"></button>
      </div>
      <div id="hero-table"></div>
    </section>
  `
}

export function renderOverview(root, view, table) {
  if (view.status === 'loading') {
    root.innerHTML = '<p class="panel state-panel" role="status">Zahlen werden geladen…</p>'
    return
  }

  if (view.status === 'failed') {
    root.innerHTML = `
      <div class="panel state-panel is-error" role="alert">
        <h2>Die Zahlen konnten nicht geladen werden</h2>
        <p>Helden und Einstellungen funktionieren weiter.</p>
        <button class="button button-primary" type="button" data-action="reload-overview">Neu laden</button>
      </div>
    `
    return
  }

  const { data } = view
  root.innerHTML = [attentionSection(data), stateSection(data), moverSection(data), tableSection(table)].join('')
  appendSkippedPosts(root, data.patch?.skipped)
  renderHeroTable(root, data, table)
}
