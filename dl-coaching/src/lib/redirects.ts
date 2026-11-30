export interface LocationParts {
  search: string
  hash: string
}

export function keepQueryAndHash(target: string, from: LocationParts, extra: Record<string, string> = {}): string {
  const params = new URLSearchParams(from.search)
  for (const [key, value] of Object.entries(extra)) params.set(key, value)
  const query = params.toString()
  return `${target}${query ? `?${query}` : ''}${from.hash}`
}

export function overviewTarget(isOwner: boolean): string {
  return isOwner ? '/leitung' : '/coach'
}

export function coacheeTarget(coacheeId: string, from: LocationParts): string {
  return keepQueryAndHash('/coach/coachings', from, { spieler: coacheeId })
}
