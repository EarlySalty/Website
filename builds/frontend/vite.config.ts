import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

const videoTitle = 'Video-Bibliothek | Deutsche Deadlock Community'
const videoDescription = 'Guides, Gameplay und Analysen zu Deadlock aus der deutschen Community, mit Lernpfaden für den Einstieg.'
const videoHead = `<link rel="icon" type="image/png" href="/brand/logo/favicon-64.png" />
  <link rel="stylesheet" href="/brand/tokens.css" />
  <link rel="stylesheet" href="/brand/nav.css" />
  <link rel="stylesheet" href="/brand/world.css" />
  <link rel="stylesheet" href="/brand/app-b.css" />`

const videoReplacements: [RegExp, string][] = [
  [/<title>[^<]*<\/title>/, `<title>${videoTitle}</title>`],
  [/(<meta property="og:title" content=")[^"]*/, `$1${videoTitle}`],
  [/(<meta name="description" content=")[^"]*/, `$1${videoDescription}`],
  [/(<meta property="og:description" content=")[^"]*/, `$1${videoDescription}`],
  [/(<meta name="theme-color" content=")[^"]*/, '$1#101415'],
  [/<link rel="icon"[^>]*>/, videoHead],
  [/<body>/, '<body class="deadlock-world world-page world-videos app">'],
]

function replaceOnce(html: string, [pattern, replacement]: [RegExp, string]) {
  if (!pattern.test(html)) throw new Error(`index.html: ${pattern} fehlt`)
  return html.replace(pattern, replacement)
}

const videoPage: Plugin = {
  name: 'video-page',
  transformIndexHtml: { order: 'post', handler: html => videoReplacements.reduce(replaceOnce, html) },
}

export default defineConfig(({ mode }) => {
  return {
    plugins: mode === 'ddl' ? [react(), videoPage] : [react()],
    base: mode === 'ddl' ? '/videos/' : '/builds/',
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      port: 3000,
      proxy: {
        '/api': {
          target: 'http://localhost:8000',
          changeOrigin: true,
        },
        '/builds/api': {
          target: 'http://localhost:8000',
          changeOrigin: true,
          rewrite: (p) => p.replace(/^\/builds\/api/, '/api'),
        },
      },
    },
  }
})
