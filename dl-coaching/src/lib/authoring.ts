import { useQuery } from '@tanstack/react-query'
import { coachingPlatform } from '@/api/client'

export function useCanAuthor(): boolean | undefined {
  const summary = useQuery({ queryKey: ['coach-summary'], queryFn: () => coachingPlatform.coachSummary() })
  if (summary.isError) return true
  return summary.data?.can_author
}
