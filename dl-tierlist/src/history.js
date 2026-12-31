import './look-b.css'

import { bindBucketButtons, el, heroCount, markBucket, percent, portrait, stateBox, tierBadge } from './look-parts.js'
import {
  fetchHeroCatalog,
  fetchTierlistHistory,
  formatPatchId,
  formatUnixDateTime,
  getInitialBucket,
  normalizeBucket,
  persistBucket,
  resolveHeroCatalog,
  syncBucketInUrl,
} from './shared.js'

const UNKNOWN_HERO = { name: 'Unbekannter Held', image_url: '' }
const STATUS_TEXT = {
  loading: { title: 'Verlauf wird geladen', text: 'Die letzten Snapshots sind gleich da.' },
  error: { title: 'Verlauf nicht geladen', text: 'Die Daten sind gerade nicht erreichbar. Versuche es gleich noch einmal.' },
  empty: { title: 'Noch kein Verlauf', text: 'Für diese Auswahl gibt es noch keine Snapshots. Wähle oben einen anderen Skill.' },
}

const state = { bucket: getInitialBucket(), loadId: 0 }

function heroesOf(snapshot) {
  return Array.isArray(snapshot?.heroes) ? snapshot.heroes : []
}

function snapshotRecords(snapshots) {
  return snapshots.map((snapshot, index) => {
    const older = heroesOf(snapshots[index + 1])
    const olderTiers = new Map(older.map((hero) => [String(hero.hero_id), hero.tier]))
    const heroes = heroesOf(snapshot).map((hero) => {
      const olderTier = olderTiers.get(String(hero.hero_id))
      return { ...hero, olderTier: olderTier && olderTier !== hero.tier ? olderTier : null }
    })
    return { snapshot, heroes, changes: heroes.filter((hero) => hero.olderTier), comparable: older.length > 0 }
  })
}

function groupByPatch(records) {
  const groups = []
  records.forEach((record) => {
    const patchId = record.snapshot.patch_id
    if (groups.at(-1)?.patchId !== patchId) groups.push({ patchId, records: [] })
    groups.at(-1).records.push(record)
  })
  return groups
}

function tierMove(hero) {
  const move = el('span', 'app-move')
  if (hero.olderTier) {
    const arrow = el('span', 'app-move__arrow', '→')
    arrow.setAttribute('aria-label', 'jetzt')
    arrow.setAttribute('role', 'img')
    move.append(tierBadge(hero.olderTier), arrow)
  }
  move.append(tierBadge(hero.tier))
  return move
}

function heroItem(hero, catalog) {
  const info = catalog.get(String(hero.hero_id)) ?? UNKNOWN_HERO
  return el(
    'li',
    'app-ledger__item',
    portrait(info, 'app-portrait'),
    el('span', 'app-ledger__name', info.name),
    el('span', 'app-ledger__value', percent(hero.wr)),
    tierMove(hero),
  )
}

function heroLedger(heroes, catalog) {
  return el('ul', 'app-ledger', ...heroes.map((hero) => heroItem(hero, catalog)))
}

function changeNote({ changes, comparable, heroes }) {
  if (!comparable || !heroes.length) return ''
  return changes.length ? `${changes.length} Tierwechsel` : 'kein Tierwechsel'
}

function snapshotSection(record, catalog, isOpen) {
  const { snapshot, heroes, changes } = record
  const summary = el(
    'summary',
    'app-fold__summary',
    el('h3', 'app-fold__title', formatUnixDateTime(snapshot.fetched_at)),
    el('span', 'app-fold__note', changeNote(record)),
    el('span', 'app-fold__note', heroCount(heroes.length)),
  )
  const content = heroes.length ? heroLedger(heroes, catalog) : el('p', 'app-muted', 'Dieser Snapshot enthält keine Helden.')
  const fold = el('details', 'app-fold', summary, content)
  fold.open = isOpen
  const section = el('section', 'app-record', fold)
  if (changes.length) section.append(heroLedger(changes, catalog))
  return section
}

function patchGroup({ patchId, records }, catalog, newest) {
  return el(
    'section',
    'app-stack',
    el('h2', 'app-backer', el('span', '', `Patch ${formatPatchId(patchId)}`)),
    ...records.map((record) => snapshotSection(record, catalog, record === newest)),
  )
}

function show(count, ...content) {
  document.getElementById('history-count').textContent = count
  document.getElementById('history-container').replaceChildren(...content)
}

function showStatus(status) {
  show('', stateBox(status, STATUS_TEXT[status], () => void loadHistoryForBucket(state.bucket)))
}

function showHistory(snapshots, catalog) {
  if (!snapshots.length) {
    showStatus('empty')
    return
  }
  const records = snapshotRecords(snapshots)
  const count = snapshots.length === 1 ? '1 Snapshot' : `${snapshots.length} Snapshots, neueste zuerst`
  show(count, ...groupByPatch(records).map((group) => patchGroup(group, catalog, records[0])))
}

async function loadHistoryForBucket(bucket) {
  state.bucket = normalizeBucket(bucket)
  persistBucket(state.bucket)
  syncBucketInUrl(state.bucket)
  markBucket(state.bucket)
  state.loadId += 1
  const loadId = state.loadId
  showStatus('loading')

  try {
    const [history, heroes] = await Promise.all([fetchTierlistHistory(state.bucket), fetchHeroCatalog()])
    if (loadId !== state.loadId) return
    showHistory(Array.isArray(history?.snapshots) ? history.snapshots : [], resolveHeroCatalog(heroes))
  } catch (error) {
    console.error('Verlauf konnte nicht geladen werden:', error)
    if (loadId === state.loadId) showStatus('error')
  }
}

document.getElementById('year').textContent = String(new Date().getFullYear())
bindBucketButtons(() => state.bucket, loadHistoryForBucket)
void loadHistoryForBucket(state.bucket)
