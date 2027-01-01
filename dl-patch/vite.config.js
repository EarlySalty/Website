import { defineConfig } from 'vite'

export default defineConfig({
  root: '.',
  base: '/patch/',
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:8772',
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
})
