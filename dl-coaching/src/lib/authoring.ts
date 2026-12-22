import { useQuery } from '@tanstack/react-query'
import { coachingPlatform } from '@/api/client'
import { isAgentError } from '@/lib/apiError'

export function useCanAuthor(): boolean | undefined {
  const summary = useQuery({ queryKey: ['coach-summary'], queryFn: () => coachingPlatform.coachSummary() })
  if (summary.isError) return isAgentError(summary.error) ? undefined : true
  return summary.data?.can_author
}
