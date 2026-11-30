export function webUrl(url: string | null | undefined): string | null {
  if (!url) return null
  const trimmed = url.trim()
  return /^https?:\/\/\S/i.test(trimmed) ? trimmed : null
}
