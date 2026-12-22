import { coachingPlatform } from '@/api/client'
import { isAgentError } from '@/lib/apiError'
import { useAppQuery } from '@/lib/useAppQuery'

export function useCanAuthor(): boolean | undefined {
  const summary = useAppQuery({ queryKey: ['coach-summary'], queryFn: () => coachingPlatform.coachSummary() })
  if (summary.isError) return isAgentError(summary.error) ? undefined : true
  return summary.data?.can_author
}
