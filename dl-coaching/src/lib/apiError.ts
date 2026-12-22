import { ApiError } from '@/api/client'
import {
  AGENT_END_URL,
  agentRefusalGuidance,
  failureKindFor,
  nextRepeatDelay,
  refetchIntervalForKind,
  type FailureKind,
  resolveStickyRefusal,
  retryDelayForCode,
  serverErrorText,
  shouldRefetchOnFocusStatus,
  shouldRetryStatus,
} from '@/lib/errorText'

export { AGENT_END_URL, agentRefusalGuidance, nextRepeatDelay, resolveStickyRefusal }

export function isAgentError(error: unknown): error is ApiError {
  return error instanceof ApiError && error.agent
}

export function pickRefusal(errors: readonly unknown[]): ApiError | null {
  return errors.filter(isAgentError).find((error) => failureKind(error) === 'unavailable') ?? errors.find(isAgentError) ?? null
}

export function leadingError(errors: readonly unknown[]): unknown {
  return pickRefusal(errors) ?? errors.find(Boolean)
}

export function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404 && !error.agent
}

export const LOGOUT_UNCONFIRMED = 'Die Abmeldung wurde nicht bestätigt. Prüfe deine Verbindung und melde dich noch einmal ab.'

export function logoutFailure(error: unknown): ApiError | null {
  if (isAgentError(error)) return error
  const status = error instanceof ApiError ? error.status : 0
  return status === 401 ? null : new ApiError(LOGOUT_UNCONFIRMED, status)
}

export function failureKind(error: unknown): FailureKind {
  return error instanceof ApiError ? failureKindFor(error.status, error.code) : failureKindFor(null, null)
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

export function queryRefetchInterval(queryHash: string, status: string, error: unknown, errorUpdateCount: number): number | false {
  return refetchIntervalForKind(queryHash, status, failureKind(error), errorUpdateCount)
}

export function shouldRefetchOnFocus(error: unknown): boolean {
  if (error instanceof ApiError) {
    return shouldRefetchOnFocusStatus(error.status)
  }
  return true
}
