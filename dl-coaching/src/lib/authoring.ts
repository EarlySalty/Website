import { coachingPlatform } from '@/api/client'
import { isAgentError } from '@/lib/apiError'
import { useAppQuery } from '@/lib/useAppQuery'

export function useAuthoring() {
  const summary = useAppQuery({ queryKey: ['coach-summary'], queryFn: () => coachingPlatform.coachSummary() })
  const assumed = summary.isError && !isAgentError(summary.error) ? true : undefined
  const canAuthor: boolean | undefined = summary.data ? summary.data.can_author : assumed
  return { summary, canAuthor }
}
