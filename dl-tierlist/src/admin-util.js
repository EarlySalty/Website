export const ASSET_BASE = (import.meta.env?.BASE_URL ?? '/').replace(/\/$/, '')

export function resolveAssetUrl(url) {
  const value = String(url ?? '').trim()
  if (!value) return ''
  if (/^https?:\/\//i.test(value) || value.startsWith('data:')) return value
  return value.startsWith('/') ? `${ASSET_BASE}${value}` : `${ASSET_BASE}/${value}`
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}
