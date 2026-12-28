import { defineConfig } from 'vite'

const clipStudioOrigin = process.env.CLIP_STUDIO_ORIGIN || 'http://127.0.0.1:8809'
const clipStudioProxy = {
  '/community-clips': { target: clipStudioOrigin, changeOrigin: false },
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
        blogTwitchSzene2026: 'blog/twitch-szene-2026/index.html',
        blogDiscordZukunft: 'blog/discord-zukunft/index.html',
        blogSpamBots2026: 'blog/spam-bots-2026/index.html',
        blogDeadlockStimmung2026: 'blog/deadlock-stimmung-2026/index.html',
        blogDeadlockSpiritSlop2026: 'blog/deadlock-spirit-slop-2026/index.html',
        blogDeadlockObjectives2026: 'blog/deadlock-objectives-2026/index.html',
        blogDeadlockGuardianImpact2026: 'blog/deadlock-guardian-impact-2026/index.html',
        blogTwitchReichweite2026: 'blog/twitch-reichweite-2026/index.html',
        blogDeadlockBrainArchitektur2026: 'blog/deadlock-brain-architektur-2026/index.html',
        blogDeadlockCheaterAnalyse2026: 'blog/deadlock-cheater-analyse-2026/index.html',
      },
    },
  },
})
