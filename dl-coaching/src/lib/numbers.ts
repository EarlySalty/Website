export function percent(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return 'Keine Daten'
  const share = value > 1 ? value : value * 100
  return `${new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 }).format(share)} %`
}

export function hours(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return 'Keine Daten'
  return `${new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 }).format(value)} Std.`
}

export function minutes(seconds: number | null | undefined): string {
  if (!seconds) return ''
  return `${Math.round(seconds / 60)} Min.`
}
