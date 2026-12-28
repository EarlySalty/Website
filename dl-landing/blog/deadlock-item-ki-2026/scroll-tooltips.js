const EDGE = 4

const fitWidth = (tip, available) => {
  tip.style.width = ''
  tip.style.whiteSpace = ''
  if (tip.offsetWidth <= available) return
  tip.style.width = `${available}px`
  tip.style.whiteSpace = 'normal'
}

const clampToFrame = (frame) => {
  const tip = frame.querySelector('.bl-tooltip.is-visible')
  if (!tip) return
  const view = frame.getBoundingClientRect()
  const origin = tip.offsetParent.getBoundingClientRect().left
  fitWidth(tip, view.width - 2 * EDGE)
  const half = tip.offsetWidth / 2 + EDGE
  const min = view.left - origin + half
  const max = view.right - origin - half
  tip.style.left = `${Math.max(min, Math.min(max, Number.parseFloat(tip.style.left)))}px`
  tip.style.top = `${Math.max(tip.offsetHeight + EDGE, Number.parseFloat(tip.style.top))}px`
}

export const keepTooltipsVisible = (selector) => document.querySelectorAll(selector).forEach((frame) => {
  frame.addEventListener('pointermove', () => clampToFrame(frame))
})
