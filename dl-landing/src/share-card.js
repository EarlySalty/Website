const W = 1200
const H = 630
const HOST = 'deutsche-deadlock-community.de'

const fit = (ctx, text, maxWidth) => {
  if (ctx.measureText(text).width <= maxWidth) return text
  let cut = text
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1)
  return `${cut.trimEnd()}…`
}

const wrap = (ctx, text, maxWidth, maxLines) => {
  const lines = ['']
  text.split(/\s+/).forEach((word) => {
    const next = `${lines.at(-1)} ${word}`.trim()
    if (ctx.measureText(next).width <= maxWidth) lines[lines.length - 1] = next
    else lines.push(word)
  })
  if (lines.length <= maxLines) return lines
  return [...lines.slice(0, maxLines - 1), fit(ctx, lines.slice(maxLines - 1).join(' '), maxWidth)]
}

const drawRow = (ctx, row, y, height) => {
  ctx.fillStyle = '#161616'
  ctx.beginPath()
  ctx.roundRect(72, y, W - 144, height - 10, 10)
  ctx.fill()
  if (row.share > 0) {
    ctx.fillStyle = 'rgba(200,168,107,0.28)'
    ctx.beginPath()
    ctx.roundRect(72, y, Math.max(12, (W - 144) * Math.min(1, row.share)), height - 10, 10)
    ctx.fill()
  }
  ctx.textBaseline = 'middle'
  const middle = y + (height - 10) / 2
  ctx.font = '700 28px Sora, sans-serif'
  ctx.fillStyle = '#efd49d'
  ctx.textAlign = 'right'
  ctx.fillText(row.value, W - 96, middle)
  const valueWidth = ctx.measureText(row.value).width
  ctx.textAlign = 'left'
  ctx.font = '600 26px Manrope, sans-serif'
  ctx.fillStyle = '#f2eee6'
  ctx.fillText(fit(ctx, row.label, W - 230 - valueWidth), 96, middle)
}

const drawCard = (ctx, { eyebrow, title, rows, note }) => {
  ctx.fillStyle = '#0b0b0b'
  ctx.fillRect(0, 0, W, H)
  ctx.strokeStyle = '#c8a86b'
  ctx.lineWidth = 3
  ctx.strokeRect(24, 24, W - 48, H - 48)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.font = '700 22px Manrope, sans-serif'
  ctx.fillStyle = '#c8a86b'
  ctx.fillText(eyebrow, 72, 86)
  ctx.font = '800 50px Sora, sans-serif'
  ctx.fillStyle = '#f2eee6'
  ctx.fillText(fit(ctx, title, W - 144), 72, 146)
  const shown = rows.slice(0, 5)
  const height = 324 / Math.max(4, shown.length)
  shown.forEach((row, i) => drawRow(ctx, row, 176 + i * height, height))
  ctx.textBaseline = 'alphabetic'
  ctx.font = '500 19px Manrope, sans-serif'
  ctx.fillStyle = '#b5aea2'
  wrap(ctx, note, W - 144, 2).forEach((line, i) => ctx.fillText(line, 72, 530 + i * 25))
  ctx.font = '700 20px Manrope, sans-serif'
  ctx.fillStyle = '#c8a86b'
  ctx.fillText(HOST, 72, 588)
}

export async function cardBlob(card) {
  await Promise.allSettled(['700 28px Sora', '800 50px Sora', '600 26px Manrope', '700 22px Manrope', '500 19px Manrope']
    .map((font) => document.fonts.load(font)))
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  drawCard(canvas.getContext('2d'), card)
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG'))), 'image/png')
  })
}

export async function saveCard(card, fileName) {
  const url = URL.createObjectURL(await cardBlob(card))
  const link = document.createElement('a')
  link.href = url
  link.download = `${fileName}.png`
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

const report = async (button, action, done) => {
  const label = button.dataset.label || button.textContent
  button.dataset.label = label
  try {
    await action()
    button.textContent = done
  } catch {
    button.textContent = 'Hat nicht geklappt'
  }
  setTimeout(() => { button.textContent = label }, 2200)
}

export function wireShare(root, getCard, getFileName, getUrl) {
  root.querySelector('[data-share="image"]')?.addEventListener('click', (event) => {
    report(event.currentTarget, () => saveCard(getCard(), getFileName()), 'Download gestartet')
  })
  root.querySelector('[data-share="link"]')?.addEventListener('click', (event) => {
    report(event.currentTarget, () => navigator.clipboard.writeText(getUrl()), 'Link kopiert')
  })
}
