import { createRequire } from 'module'

const require = createRequire('/home/nathanael/Documents/claude-config/tools/sichtpruefung/package.json')
const { chromium } = require('playwright-core')

const [cdp, url, width, height, out] = process.argv.slice(2)
const cookie = process.env.RIG_COOKIE || ''
const browser = await chromium.connectOverCDP(cdp)
const context = await browser.newContext({ viewport: { width: Number(width), height: Number(height) } })
if (cookie) {
  await context.addCookies([{ name: 'ddc_session', value: cookie, url: new URL(url).origin }])
}
const page = await context.newPage()
const failed = []
page.on('response', (response) => {
  if (response.status() >= 400) failed[failed.length] = `${response.status()} ${response.url()}`
})
await page.goto(url, { waitUntil: 'load' })
await page.waitForLoadState('networkidle').catch(() => {})
await page.waitForTimeout(800)
const metrics = await page.evaluate(() => ({
  innerWidth,
  scrollWidth: document.documentElement.scrollWidth,
  title: document.title,
}))
await page.screenshot({ path: out, fullPage: true })
console.error(JSON.stringify({ url, ...metrics, failed }))
await context.close()
await browser.close()
