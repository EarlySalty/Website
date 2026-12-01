#!/usr/bin/env node
/**
 * Generiert die öffentliche Sitemap.
 *
 * Aufruf: node scripts/build-sitemap.mjs [ausgabedatei]
 *
 * Ohne Ausgabedatei wird dl-landing/dist/sitemap.xml geschrieben. Die
 * Patchnotes kommen aus dem veröffentlichten Index der Patchnotes-Ausgabe und
 * erscheinen ohne Handpflege. Bestehende locs aus der Quelle
 * dl-landing/public/sitemap.xml bleiben erhalten.
 */

import { readFileSync, writeFileSync, statSync, existsSync, renameSync } from 'node:fs'
import { dirname, basename, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { excludedFromSitemap } from './crawler-policy.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(__dirname, '..')
const SITE = 'https://deutsche-deadlock-community.de'
const SOURCE_SITEMAP = resolve(REPO_ROOT, 'dl-landing/public/sitemap.xml')
const DIST_SITEMAP = resolve(REPO_ROOT, 'dl-landing/dist/sitemap.xml')
const OUT = process.argv[2] ? resolve(process.argv[2]) : SOURCE_SITEMAP
const PATCHNOTES_ROOT = process.env.PATCHNOTES_WEB ?? '/home/nathanael/Documents/Runtime/patchnotes-web'

const ENTRIES = [
  { path: '/',                        src: resolve(REPO_ROOT, 'deco-elevator-new/index.html') },
  { path: '/mitspieler/',             src: resolve(REPO_ROOT, 'dl-landing/mitspieler/index.html') },
  { path: '/coaching/',               src: resolve(REPO_ROOT, 'dl-landing/coaching/index.html') },
  { path: '/coaching/so-laeufts',     src: resolve(REPO_ROOT, 'dl-coaching/src/content/soLaeufts.ts') },
  { path: '/streamer/',               src: resolve(REPO_ROOT, 'dl-landing/streamer/index.html') },
  { path: '/helden/',                 src: resolve(REPO_ROOT, 'dl-landing/helden/index.html') },
  { path: '/guides/anfaenger/',       src: resolve(REPO_ROOT, 'dl-landing/guides/anfaenger/index.html') },
  { path: '/beitreten/',              src: resolve(REPO_ROOT, 'dl-landing/beitreten/index.html') },
  { path: '/patch/',                  src: resolve(REPO_ROOT, 'dl-patch/index.html') },
  { path: '/devfeed/',                src: resolve(REPO_ROOT, 'dl-devfeed/index.html') },
  { path: '/devfeed/api-docs/',       src: resolve(REPO_ROOT, 'dl-devfeed/api-docs/index.html') },
  { path: '/aktivitaet/',             src: resolve(REPO_ROOT, 'dl-activity/index.html') },
  { path: '/builds/',                 src: resolve(REPO_ROOT, 'dl-tierlist/index.html') },
  { path: '/transparenz/',            src: resolve(REPO_ROOT, 'dl-landing/transparenz/index.html') },
  { path: '/blog/',                   src: resolve(REPO_ROOT, 'dl-landing/blog/index.html') },
  { path: '/blog/twitch-szene-2026/', src: resolve(REPO_ROOT, 'dl-landing/blog/twitch-szene-2026/index.html') },
]

const todayIso = new Date().toISOString().slice(0, 10)

function lastmodOf(absPath) {
  if (!existsSync(absPath)) return todayIso
  try {
    const date = execFileSync('git', ['-C', dirname(absPath), 'log', '-1', '--format=%cs', '--', basename(absPath)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    return date || statSync(absPath).mtime.toISOString().slice(0, 10)
  } catch {
    return statSync(absPath).mtime.toISOString().slice(0, 10)
  }
}

function existingLocs(xmlPath) {
  if (!existsSync(xmlPath)) return new Map()
  const xml = readFileSync(xmlPath, 'utf8')
  const locs = new Map()
  const re = /<url>\s*<loc>([^<]+)<\/loc>\s*(?:<lastmod>([^<]*)<\/lastmod>)?/g
  let match
  while ((match = re.exec(xml))) {
    const loc = match[1].trim()
    const path = loc.startsWith(SITE) ? loc.slice(SITE.length) || '/' : loc
    locs.set(path, match[2] || todayIso)
  }
  return locs
}

const merged = existingLocs(SOURCE_SITEMAP)
if (merged.has('/streamer/onboarding/')) {
  merged.set('/twitch/onboarding', merged.get('/streamer/onboarding/'))
  merged.delete('/streamer/onboarding/')
}

for (const { path, src } of ENTRIES) {
  merged.set(path, lastmodOf(src))
}

const patchnotesIndexes = ['index.json', 'en/index.json']
  .map((name) => resolve(PATCHNOTES_ROOT, name))
  .filter((path) => existsSync(path))
  .map((path) => JSON.parse(readFileSync(path, 'utf8')))

for (const path of [...merged.keys()]) {
  if (path.startsWith('/patchnotes/')) merged.delete(path)
}
let newestPatch = todayIso
for (const items of patchnotesIndexes) {
  for (const item of items) {
    if (typeof item?.url !== 'string') continue
    const path = item.url.startsWith(SITE) ? item.url.slice(SITE.length) : item.url
    const lastmod = typeof item.posted_at === 'string' ? item.posted_at.slice(0, 10) : todayIso
    if (lastmod > newestPatch) newestPatch = lastmod
    merged.set(path, lastmod)
  }
}
if (patchnotesIndexes.length > 0) {
  merged.set('/patchnotes/', newestPatch)
  merged.set('/patchnotes/en/', newestPatch)
}

for (const path of [...merged.keys()]) {
  if (path === '/docs/' || path.startsWith('/docs/') || path === '/faq/' || excludedFromSitemap(path) || path === '/blog/discord-zukunft/') merged.delete(path)
}

for (const noIndex of [
  '/twitch/impressum',
  '/twitch/impressum/',
  '/twitch/datenschutz',
  '/twitch/datenschutz/',
  '/twitch/agb',
  '/twitch/agb/',
]) {
  merged.delete(noIndex)
}

const urls = [...merged.entries()]
  .sort((a, b) => {
    if (a[0] === '/') return -1
    if (b[0] === '/') return 1
    return a[0].localeCompare(b[0], 'de')
  })
  .map(([path, lastmod]) => `  <url>\n    <loc>${SITE}${path}</loc>\n    <lastmod>${lastmod}</lastmod>\n  </url>`)
  .join('\n')

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`

const outputs = process.argv[2] ? [OUT] : [DIST_SITEMAP]
for (const output of outputs) {
  const temp = `${output}.tmp-${process.pid}`
  writeFileSync(temp, xml, 'utf8')
  renameSync(temp, output)
}
console.log(`[build-sitemap] ${merged.size} URLs -> ${outputs.join(', ')}`)
