import { existsSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const clipStudioOrigin = process.env.CLIP_STUDIO_ORIGIN || 'http://127.0.0.1:8809'
const clipStudioProxy = {
  '/community-clips': { target: clipStudioOrigin, changeOrigin: false },
}

const blogDir = fileURLToPath(new URL('./blog/', import.meta.url))

function blogPostInputs() {
  const slugs = readdirSync(blogDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(`${blogDir}${entry.name}/index.html`))
    .map((entry) => entry.name)
    .sort()
  return Object.fromEntries(slugs.map((slug) => [`blog-${slug}`, `blog/${slug}/index.html`]))
}

export default defineConfig({
  base: '/',
  server: {
    port: 5173,
    host: true,
    proxy: clipStudioProxy,
  },
  preview: {
    proxy: clipStudioProxy,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      input: {
        home: 'index.html',
        mitspieler: 'mitspieler/index.html',
        survey: 'survey/index.html',
        coaching: 'coaching/index.html',
        streamer: 'streamer/index.html',
        helden: 'helden/index.html',
        guideAnfaenger: 'guides/anfaenger/index.html',
        beitreten: 'beitreten/index.html',
        transparenz: 'transparenz/index.html',
        wohin: 'wohin/index.html',
        blog: 'blog/index.html',
        ...blogPostInputs(),
      },
    },
  },
})
