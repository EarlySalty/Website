import { createRequire } from 'module'

const require = createRequire('/home/nathanael/Documents/claude-config/tools/sichtpruefung/package.json')
const { chromium } = require('playwright-core')

const [cdp, url, width, height, out] = process.argv.slice(2)
const cookie = process.env.RIG_COOKIE || ''
const click = process.env.RIG_CLICK || ''
const browser = await chromium.connectOverCDP(cdp)
const context = await browser.newContext({ viewport: { width: Number(width), height: Number(height) }, reducedMotion: 'reduce' })
if (cookie) {
  await context.addCookies([{ name: 'ddc_session', value: cookie, url: new URL(url).origin }])
}
const page = await context.newPage()
const failed = []
page.on('response', (response) => {
  if (response.status() >= 400) failed[failed.length] = `${response.status()} ${response.url()}`
})
await page.goto(url, { waitUntil: 'load' })
await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {})
await page.waitForFunction(() => !document.querySelector('.spinner'), null, { timeout: 8000 }).catch(() => {})
await page.waitForTimeout(400)
if (click) {
  await page.click(click)
  await page.waitForTimeout(500)
}
const metrics = await page.evaluate(() => ({
  innerWidth,
  scrollWidth: document.documentElement.scrollWidth,
  title: document.title,
  finalUrl: location.href,
  emDash: document.body.innerText.includes('\u2014'),
  notice: document.querySelector('.route-notice')?.textContent || null,
  wide: [...document.querySelectorAll('body *')].filter((el) => {
    if (el.getBoundingClientRect().right <= innerWidth + 1 || getComputedStyle(el).position === 'fixed') return false
    for (let parent = el.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      const overflow = getComputedStyle(parent).overflowX
      if ((overflow === 'auto' || overflow === 'scroll') && parent.getBoundingClientRect().right <= innerWidth + 1) return false
    }
    return true
  }).length,
}))
await page.screenshot({ path: out, fullPage: !click })
console.error(JSON.stringify({ url, ...metrics, failed }))
await context.close()
await browser.close()
