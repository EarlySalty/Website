import { RANKS } from './coachingRequest.ts'

export interface ProfileRanges {
  rankMin: string
  rankMax: string
  vacationFrom: string
  vacationUntil: string
}

export function validateProfileRanges({ rankMin, rankMax, vacationFrom, vacationUntil }: ProfileRanges): Record<string, string> {
  const errors: Record<string, string> = {}
  const ranks: readonly string[] = RANKS
  if (rankMin && rankMax && ranks.indexOf(rankMin) > ranks.indexOf(rankMax)) errors.rank = 'Der niedrigste Rang darf nicht über dem höchsten liegen.'
  if (!!vacationFrom !== !!vacationUntil) errors.vacation = 'Bitte für den Urlaub Beginn und Ende angeben oder beide Felder leeren.'
  else if (vacationFrom && vacationUntil && vacationUntil < vacationFrom) errors.vacation = 'Das Urlaubsende darf nicht vor dem Beginn liegen.'
  return errors
}

export function dateOnly(value: string | null | undefined): string {
  return value ? value.slice(0, 10) : ''
}

export function rankRange(min?: string | null, max?: string | null): string | null {
  if (min && max) return min === max ? min : `${min} bis ${max}`
  if (min) return `ab ${min}`
  if (max) return `bis ${max}`
  return null
}
