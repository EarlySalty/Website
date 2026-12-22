import { ApiError } from '@/api/client'
import {
  AGENT_END_URL,
  agentRefusalGuidance,
  agentUnavailableDelay,
  refetchIntervalForStatus,
  resolveStickyRefusal,
  retryDelayForCode,
  serverErrorText,
  shouldRefetchOnFocusStatus,
  shouldRetryStatus,
} from '@/lib/errorText'

export { AGENT_END_URL, agentRefusalGuidance, agentUnavailableDelay, resolveStickyRefusal }

export function isAgentError(error: unknown): error is ApiError {
  return error instanceof ApiError && error.agent
}

export function isAgentUnavailable(error: unknown): error is ApiError {
  return error instanceof ApiError && error.code === 'agent_session_unavailable'
}

export function agentErrorText(error: unknown, fallback: string): string {
  return isAgentError(error) ? error.message : fallback
}

export function apiErrorText(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback
  return error.agent ? error.message : serverErrorText(error.status, error.message, fallback)
}

export function shouldRetryQuery(failureCount: number, error: unknown, maxRetries = 1): boolean {
  if (error instanceof ApiError) {
    return shouldRetryStatus(failureCount, error.status, error.code, maxRetries)
  }
  return failureCount < maxRetries
}

export function queryRetryDelay(attemptIndex: number, error: unknown): number {
  const code = error instanceof ApiError ? error.code : null
  return retryDelayForCode(attemptIndex, code)
}

export function queryRefetchInterval(status: string, error: unknown, errorUpdateCount: number): number | false {
  const code = error instanceof ApiError ? error.code : null
  return refetchIntervalForStatus(status, code, errorUpdateCount)
}

export function shouldRefetchOnFocus(error: unknown): boolean {
  if (error instanceof ApiError) {
    return shouldRefetchOnFocusStatus(error.status)
  }
  return true
}
