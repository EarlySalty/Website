import { createRequire } from 'module'

const require = createRequire('/home/nathanael/Documents/claude-config/tools/sichtpruefung/package.json')
const { chromium } = require('playwright-core')

const [cdp, url, width, out, mode] = process.argv.slice(2)
const cookie = process.env.RIG_COOKIE || ''
const browser = await chromium.connectOverCDP(cdp)
const context = await browser.newContext({ viewport: { width: Number(width), height: 1000 }, reducedMotion: 'reduce' })
if (cookie) await context.addCookies([{ name: 'ddc_session', value: cookie, url: new URL(url).origin }])
const page = await context.newPage()
await page.goto(url, { waitUntil: 'load' })
await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {})
await page.waitForFunction(() => !document.querySelector('.spinner'), null, { timeout: 8000 }).catch(() => {})
await page.waitForTimeout(400)

const rect = (sel) => page.evaluate((s) => {
  const el = document.querySelector(s)
  if (!el) return null
  const r = el.getBoundingClientRect()
  return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), width: Math.round(r.width) }
}, sel)

const state = async (label) => ({
  label,
  scrollY: await page.evaluate(() => Math.round(scrollY)),
  header: await rect('.coaching-header'),
  h1: await rect('h1'),
})

const result = { url, innerWidth: await page.evaluate(() => innerWidth) }
result.widths = {
  frame: await rect('.app-frame'),
  main: await rect('.app-main'),
  grid: await rect('.app-main .content-grid'),
  prose: await rect(".content-cards"),
}
result.cards = await page.evaluate(() => [...document.querySelectorAll('.content-cards section')].map((s) => {
  const r = s.getBoundingClientRect()
  return { id: s.id, left: Math.round(r.left), top: Math.round(r.top + scrollY), width: Math.round(r.width), height: Math.round(r.height), rects: s.getClientRects().length }
}))
result.states = [await state('load')]
if (mode === 'scroll') {
  await page.evaluate(() => scrollTo(0, 60))
  await page.waitForTimeout(200)
  result.states.push(await state('scroll60'))
  await page.screenshot({ path: out.replace('.png', '_scroll60.png') })
  const target = await page.evaluate(() => document.querySelectorAll('.content-cards section')[2]?.id || '')
  if (target) {
    await page.evaluate((id) => { location.hash = id }, target)
    await page.waitForTimeout(300)
    result.states.push({ ...(await state('hash-' + target)), target: await rect('#' + target) })
    await page.screenshot({ path: out.replace('.png', '_hash.png') })
  }
  await page.evaluate(() => scrollTo(0, 0))
}
await page.screenshot({ path: out, fullPage: true })
console.log(JSON.stringify(result))
await context.close()
await browser.close()
