#!/usr/bin/env node
/**
 * Generiert dl-landing/helden/index.html aus scripts/data/heroes.json.
 * Pre-rendert die Hero-Übersicht statisch — gut für SEO (Googlebot
 * indexiert sofort, kein Client-Side Render nötig).
 *
 * Wann erneut ausführen:
 *  - Wenn ein neuer Hero im Spiel released wurde -> heroes.json updaten + Script laufen lassen
 *  - Wenn Tagline / Schwierigkeitsgrad / Lane-Zuordnung angepasst werden soll
 *
 * Aufruf: node scripts/gen-heroes-page.mjs
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(__dirname, '..')
const DATA_PATH = resolve(REPO_ROOT, 'scripts/data/heroes.json')
const OUT_PATH = resolve(REPO_ROOT, 'dl-landing/helden/index.html')

const SITE = 'https://deutsche-deadlock-community.de'
const INVITE = 'https://discord.gg/FAjsMBByAD'

const data = JSON.parse(readFileSync(DATA_PATH, 'utf8'))
const heroes = data.heroes || []

if (heroes.length === 0) {
  throw new Error('heroes.json ist leer')
}

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const portrait = (hero) => hero.portrait ?? `/heroes/${hero.slug}.png`

// ── Filter-Sets für Header-Pills ────────────────────────────────────────
const roles = [...new Set(heroes.map((h) => h.role).filter(Boolean))].sort()
const lanes = [...new Set(heroes.map((h) => h.lane).filter(Boolean))].sort()
const difficulties = ['Einsteiger', 'Fortgeschritten', 'Schwer']

// ── Hero-Cards ──────────────────────────────────────────────────────────
const cardsHtml = heroes
  .map(
    (h) => `      <article class="hero-card" data-role="${escapeHtml(h.role ?? '')}" data-lane="${escapeHtml(h.lane ?? '')}" data-difficulty="${escapeHtml(h.difficulty ?? '')}">
        <div class="hero-card-portrait">
          <img src="${escapeHtml(portrait(h))}" alt="${escapeHtml(h.name)} Portrait" width="160" height="160" loading="lazy" decoding="async" />
        </div>
        <div class="hero-card-body">
          <h3>${escapeHtml(h.name)}</h3>${h.role || h.lane || h.difficulty ? `
          <div class="hero-card-tags">${h.role ? `
            <span class="hero-tag hero-tag--role">${escapeHtml(h.role)}</span>` : ''}${h.lane ? `
            <span class="hero-tag hero-tag--lane">${escapeHtml(h.lane)}-Lane</span>` : ''}${h.difficulty ? `
            <span class="hero-tag hero-tag--difficulty hero-tag--difficulty-${escapeHtml(h.difficulty.toLowerCase())}">${escapeHtml(h.difficulty)}</span>` : ''}
          </div>` : ''}${h.tagline ? `
          <p class="hero-card-tagline">${escapeHtml(h.tagline)}</p>` : ''}
        </div>
      </article>`,
  )
  .join('\n')

// ── JSON-LD ItemList aller Helden ───────────────────────────────────────
const itemListJson = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'CollectionPage',
      '@id': `${SITE}/helden/#webpage`,
      name: 'Alle Deadlock Helden — Deutsche Übersicht',
      url: `${SITE}/helden/`,
      description: `Komplette Liste aller ${heroes.length} Deadlock-Helden mit Lane-Zuordnung, Rolle und Einsteiger-Empfehlung. Auf Deutsch, sortierbar, ständig aktualisiert.`,
      inLanguage: 'de-DE',
      isPartOf: { '@id': `${SITE}/#website` },
      breadcrumb: { '@id': `${SITE}/helden/#breadcrumb` },
      mainEntity: { '@id': `${SITE}/helden/#hero-list` },
    },
    {
      '@type': 'BreadcrumbList',
      '@id': `${SITE}/helden/#breadcrumb`,
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Start', item: `${SITE}/` },
        { '@type': 'ListItem', position: 2, name: 'Helden', item: `${SITE}/helden/` },
      ],
    },
    {
      '@type': 'ItemList',
      '@id': `${SITE}/helden/#hero-list`,
      name: 'Deadlock Helden',
      numberOfItems: heroes.length,
      itemListElement: heroes.map((h, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        item: {
          '@type': 'Thing',
          name: h.name,
          description: h.tagline,
          image: `${SITE}${portrait(h)}`,
        },
      })),
    },
  ],
}

// ── Template ────────────────────────────────────────────────────────────
const filtersHtml = `
        <div class="filter-group" role="group" aria-label="Nach Schwierigkeit filtern">
          <button class="filter-pill is-active" type="button" data-filter-difficulty="all">Alle Schwierigkeiten</button>
          ${difficulties.map((d) => `<button class="filter-pill" type="button" data-filter-difficulty="${escapeHtml(d)}">${escapeHtml(d)}</button>`).join('\n          ')}
        </div>
        <div class="filter-group" role="group" aria-label="Nach Rolle filtern">
          <button class="filter-pill is-active" type="button" data-filter-role="all">Alle Rollen</button>
          ${roles.map((r) => `<button class="filter-pill" type="button" data-filter-role="${escapeHtml(r)}">${escapeHtml(r)}</button>`).join('\n          ')}
        </div>`

const html = `<!doctype html>
<html lang="de">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />
  <title>Alle Deadlock Helden ( ${heroes.length} ) — Deutsche Übersicht | Deutsche Deadlock Community</title>
  <meta name="description" content="Übersicht aller ${heroes.length} Deadlock-Helden auf Deutsch. Mit Lane-Zuordnung, Rolle und Einsteiger-Empfehlung. Filter für Anfänger, Carry, Mage, Tank und mehr." />
  <link rel="canonical" href="${SITE}/helden/" />
  <link rel="alternate" hreflang="de" href="${SITE}/helden/" />
  <link rel="alternate" hreflang="x-default" href="${SITE}/helden/" />
  <meta name="theme-color" content="#101415" />
  <meta name="keywords" content="Deadlock Helden, Deadlock Heroes, Deadlock Hero Liste, Deadlock Charaktere, Deadlock alle Helden, Deadlock Heroes deutsch, Deadlock Anfänger Helden, Deadlock einfache Helden" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="${SITE}/helden/" />
  <meta property="og:title" content="Alle Deadlock Helden auf Deutsch ( ${heroes.length} )" />
  <meta property="og:description" content="Komplette Hero-Übersicht mit Lane, Rolle und Schwierigkeitsgrad. Auf Deutsch, sortier- und filterbar." />
  <meta property="og:image" content="${SITE}/images/og-logo.png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="Alle Deadlock Helden — Deutsche Deadlock Community" />
  <meta property="og:locale" content="de_DE" />
  <meta property="og:site_name" content="Deutsche Deadlock Community" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="Alle Deadlock Helden auf Deutsch" />
  <meta name="twitter:description" content="${heroes.length} Helden mit Lane, Rolle und Schwierigkeit. Filter für Einsteiger und mehr." />
  <meta name="twitter:image" content="${SITE}/images/og-logo.png" />
  <link rel="sitemap" type="application/xml" href="/sitemap.xml" />
  <link rel="icon" type="image/png" href="/brand/logo/favicon-64.png">
  <script type="application/ld+json">
${JSON.stringify(itemListJson, null, 2)}
  </script>
  <link rel="stylesheet" href="/brand/tokens.css" />
  <link rel="stylesheet" href="/brand/nav.css" />
  <link rel="stylesheet" href="/brand/world.css" />
  <script type="module" src="/src/heroes.js"></script>
  <script src="/brand/nav.js" defer></script>
</head>
<body class="deadlock-world world-page world-helden">
  <a href="#main" class="sr-only">Zum Inhalt springen</a>
  <div class="site-shell">
    <header class="world-header">
      <a class="brand" href="/" aria-label="Deutsche Deadlock Community">
        <img src="/brand/logo/logo-192.png" class="brand-logo" alt="" width="54" height="54">
        <img src="/brand/logo/wordmark.svg" class="brand-wordmark-img" alt="" width="220" height="48">
      </a>
      <nav class="world-nav" aria-label="Community-Wege">
        <a href="/mitspieler/">Mitspieler</a><a href="/coaching/">Coaching</a><a href="/patch/">Patch-Verlauf</a>
        <a class="world-button" href="${INVITE}" target="_blank" rel="noopener noreferrer">Beitreten</a>
      </nav>
    </header>

    <main id="main">
      <section class="world-hero world-poster world-small-hero world-head">
        <picture class="world-picture">
          <source type="image/avif" srcset="/brand/world/heroes-960.avif 960w, /brand/world/heroes-1920.avif 1920w" sizes="100vw">
          <img src="/brand/world/heroes-1920.webp" srcset="/brand/world/heroes-960.webp 960w, /brand/world/heroes-1920.webp 1920w" sizes="100vw" width="1920" height="1080" fetchpriority="high" alt="">
        </picture>
        <div class="world-wrap">
          <div class="world-copy">
            <p class="world-invitation">${heroes.length} Helden · auf Deutsch</p>
            <h1>Alle Deadlock Helden im Überblick</h1>
            <p>Komplette Übersicht der ${heroes.length} spielbaren Charaktere mit Rolle, Lane-Zuordnung und Schwierigkeitsgrad. Such dir einen passenden Hero — dann komm in den Discord und lern ihn mit der Community.</p>
            <p class="header-live" aria-label="Aktuell online im Discord">
              <span class="header-live-dot" aria-hidden="true"></span>
              <span class="header-live-text"><span data-stat="online">—</span> online</span>
            </p>
          </div>
        </div>
      </section>

      <section class="heroes-filters">
        <div class="container">
          <div class="filter-bar">${filtersHtml}
          </div>
          <p class="filter-hint" data-filter-hint><span data-filter-count>${heroes.length}</span> Helden angezeigt</p>
        </div>
      </section>

      <section class="heroes-grid-section">
        <div class="container">
          <div class="heroes-grid" data-heroes-grid>
${cardsHtml}
          </div>
        </div>
      </section>

      <section class="world-chapter world-chapter--rust world-cta">
        <div class="world-wrap">
          <h2>Du willst einen Hero richtig lernen?</h2>
          <p>Im Discord findest du Mitspieler für jede Lane — und Coaching für jeden Hero, kostenlos.</p>
          <div class="world-actions">
            <a class="world-button world-button--ink" href="${INVITE}" target="_blank" rel="noopener noreferrer">Discord beitreten</a>
            <a class="world-button world-button--ink-outline" href="/coaching/">Zum Coaching</a>
          </div>
        </div>
      </section>
    </main>

    <footer class="world-footer">
      <div class="world-footer-top">
        <div><strong>Deutsche Deadlock Community</strong><p>Mitspieler, Coaching und Deadlock auf Deutsch. Betrieben von EarlySalty.</p></div>
        <nav aria-label="Seiten"><a href="/mitspieler/">Mitspieler</a><a href="/coaching/">Coaching</a><a href="/aktivitaet/">Aktivität &amp; Ränge</a><a href="/patchnotes/">Patchnotes</a><a href="/helden/">Helden</a><a href="/streamer/">Streamer</a><a href="/twitch/dashboard">Partner-Dashboard</a><a href="/beitreten/">Beitreten</a><a href="/builds/">Builds</a><a href="/turnier/">Turnier</a></nav>
        <nav aria-label="Weitere Links"><a href="${INVITE}" target="_blank" rel="noopener noreferrer">Discord</a><a href="/patch/">Patch-Verlauf</a><a href="/blog/">Blog</a><a href="/twitch/impressum">Impressum</a><a href="/twitch/datenschutz">Datenschutz</a><a href="/twitch/agb">AGB</a></nav>
      </div>
      <p class="world-footer-note">Betrieben von Nathanael Golla. Inoffizielles Community-Projekt. Nicht mit Valve verbunden. Deadlock und die Spielbilder gehören Valve. Informationen zur YouTube-Verbindung und zu Google-Daten stehen in der Datenschutzerklärung.</p>
    </footer>
  </div>
  <!-- Cloudflare Web Analytics --><script type='module' src='https://static.cloudflareinsights.com/beacon.min.js' data-cf-beacon='{"token": "243469fbeb3f43d995584a9e2e779ca6"}'></script><!-- End Cloudflare Web Analytics -->
</body>
</html>
`

mkdirSync(dirname(OUT_PATH), { recursive: true })
writeFileSync(OUT_PATH, html, 'utf8')
console.log(`[gen-heroes-page] ${heroes.length} Helden -> ${OUT_PATH}`)
