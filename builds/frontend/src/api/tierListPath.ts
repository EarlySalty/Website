import type { TierList } from '@/types'

export function tierListPath(list: TierList): string {
  const path = `/tierlists/${list.id}`
  return list.secretCode ? `${path}?secret=${encodeURIComponent(list.secretCode)}` : path
}
