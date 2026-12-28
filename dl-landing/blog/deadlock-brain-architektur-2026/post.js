function bindToggle(groupId, onSelect) {
  const buttons = document.querySelectorAll(`#${groupId} button`)
  buttons.forEach((button) => {
    button.addEventListener('click', () => {
      buttons.forEach((other) => {
        other.classList.toggle('is-active', other === button)
        other.setAttribute('aria-pressed', String(other === button))
      })
      onSelect(button.dataset)
    })
  })
}

function showOnly(selector, isVisible) {
  document.querySelectorAll(selector).forEach((el) => {
    el.hidden = !isVisible(el.dataset)
  })
}

bindToggle('arch-toggle', ({ mode }) => showOnly('[data-arch]', (d) => d.arch === mode))
bindToggle('bench-toggle', ({ metric }) => showOnly('[data-bench]', (d) => d.bench === metric))
bindToggle('inc-filters', ({ cat }) => showOnly('#inc-grid [data-cat]', (d) => cat === 'all' || d.cat === cat))
