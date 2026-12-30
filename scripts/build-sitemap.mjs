#!/usr/bin/env node
import { readFileSync, writeFileSync, statSync, existsSync } from 'node:fs'
import { dirname, basename, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { excludedFromSitemap } from './crawler-policy.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(__dirname, '..')
const SITE = 'https://deutsche-deadlock-community.de'
const SOURCE_SITEMAP = resolve(REPO_ROOT, 'dl-landing/public/sitemap.xml')
const OUT = process.argv[2] ? resolve(process.argv[2]) : SOURCE_SITEMAP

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
  { path: '/updates/',               src: resolve(REPO_ROOT, 'deco-elevator-new/updates/index.html') },
  { path: '/updates/city-never-sleeps/', src: resolve(REPO_ROOT, 'deco-elevator-new/updates/city-never-sleeps/index.html') },
  { path: '/updates/old-gods-new-blood/', src: resolve(REPO_ROOT, 'deco-elevator-new/updates/old-gods-new-blood/index.html') },
  { path: '/earlysalty/',             src: resolve(REPO_ROOT, 'earlysalty/index.html') },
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

function isRetiredDocsPath(path) {
  return path === '/docs' || path.startsWith('/docs/') || path === '/faq' || path.startsWith('/faq/')
}

const merged = existingLocs(SOURCE_SITEMAP)
if (merged.has('/streamer/onboarding/')) {
  merged.set('/twitch/onboarding', merged.get('/streamer/onboarding/'))
  merged.delete('/streamer/onboarding/')
}

for (const path of [...merged.keys()]) {
  if (isRetiredDocsPath(path)) merged.delete(path)
}

for (const { path, src } of ENTRIES) {
  merged.set(path, lastmodOf(src))
}

for (const path of [...merged.keys()]) {
  if (excludedFromSitemap(path) || path === '/blog/discord-zukunft/') merged.delete(path)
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

writeFileSync(OUT, xml, 'utf8')
console.log(`[build-sitemap] ${merged.size} URLs -> ${OUT}`)
