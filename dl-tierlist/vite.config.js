import { defineConfig } from 'vite'
import { fixtureApi } from './fixtures/mock-api.js'

export default defineConfig({
  base: '/builds/',
  plugins: process.env.TIERLIST_FIXTURES === '1' ? [fixtureApi()] : [],
  server: { port: 5174, host: true },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      input: {
        home: 'index.html',
        history: 'history/index.html',
        admin: 'admin/index.html',
        'look-a': 'look-a/index.html',
        'look-b': 'look-b/index.html',
      },
    },
  },
})
