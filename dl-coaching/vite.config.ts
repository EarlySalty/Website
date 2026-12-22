import { createServer, defineConfig, type Plugin, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const rootMarker = '<div id="root"></div>'

async function renderPublicMarkup(server: ViteDevServer) {
  const { PublicCoachingPage } = await server.ssrLoadModule('/src/components/CoachingPublic.tsx')
  return renderToStaticMarkup(createElement(PublicCoachingPage))
}

async function renderPublicMarkupForBuild() {
  const server = await createServer({
    configFile: false,
    root: __dirname,
    plugins: [react()],
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  try {
    return await renderPublicMarkup(server)
  } finally {
    await server.close()
  }
}

function publicCoachingHtml(): Plugin {
  let cached: Promise<string> | null = null

  function cachedPublicMarkup(server: ViteDevServer) {
    if (cached) return cached
    const rendering = renderPublicMarkup(server)
    cached = rendering
    rendering.catch(() => {
      if (cached === rendering) cached = null
    })
    return rendering
  }

  return {
    name: 'public-coaching-html',
    hotUpdate({ modules }) {
      if (this.environment.name === 'ssr' && modules.length) cached = null
    },
    transformIndexHtml: {
      order: 'pre',
      async handler(html, context) {
        if (!html.includes(rootMarker)) throw new Error('Public coaching HTML root marker missing')
        const markup = context.server ? await cachedPublicMarkup(context.server) : await renderPublicMarkupForBuild()
        return html.replace(rootMarker, '<div id="root">' + markup + '</div>')
      },
    },
  }
}

export default defineConfig({
  plugins: [react(), publicCoachingHtml()],
  base: '/coaching/',
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 3001,
    proxy: {
      '/coaching/api': {
        target: 'http://localhost:8772',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/coaching\/api/, '/api'),
      },
    },
  },
})
