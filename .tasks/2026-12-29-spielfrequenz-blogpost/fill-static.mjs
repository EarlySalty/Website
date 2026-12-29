// Schreibt die Zahlen aus data.js als statischen Text in beide Sprachfassungen
// und setzt wordCount im JSON-LD aus dem Text von <article>.
// Aufruf aus dem Repo-Wurzelverzeichnis: node .tasks/2026-12-29-spielfrequenz-blogpost/fill-static.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { werte } from '../../dl-landing/blog/deadlock-spielfrequenz-2026/fill.js'

const SEITEN = [
  ['dl-landing/blog/deadlock-spielfrequenz-2026/index.html', 'de'],
  ['dl-landing/blog/deadlock-play-frequency-2026/index.html', 'en'],
]

let fehler = 0
for (const [pfad, lang] of SEITEN) {
  const w = werte(lang)
  let html = readFileSync(pfad, 'utf8')
  html = html.replace(/(<span data-fill="([^"]+)">)([^<]*)(<\/span>)/g, (all, open, key, _alt, close) => {
    if (w[key] === undefined) {
      console.error(`${pfad}: unbekannter Schlüssel ${key}`)
      fehler += 1
      return all
    }
    return `${open}${w[key]}${close}`
  })
  const article = html.slice(html.indexOf('<article>'), html.indexOf('</article>'))
  const woerter = article
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&[a-z]+;/g, ' ')
    .split(/\s+/)
    .filter((t) => /[\p{L}\p{N}]/u.test(t)).length
  html = html.replace(/"wordCount": \d+/, `"wordCount": ${woerter}`)
  // Die Beschreibungen im <head> sind statisch; ihre Zahlen müssen zu data.js passen.
  const prozent = (k) => (lang === 'de' ? `${w[k]} %` : `${w[k]}%`)
  for (const m of html.matchAll(/<meta (?:property|name)="(?:og|twitter):description" content="([^"]*)"/g)) {
    for (const k of ['asc-4-wr', 'asc-8-wr']) {
      if (!m[1].includes(prozent(k))) {
        console.error(`${pfad}: Beschreibung enthält ${prozent(k)} nicht`)
        fehler += 1
      }
    }
  }
  writeFileSync(pfad, html)
  console.log(`${pfad}: ${woerter} Wörter`)
}
process.exit(fehler ? 1 : 0)
