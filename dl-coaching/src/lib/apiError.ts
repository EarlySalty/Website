import { ApiError } from '@/api/client'
import { serverErrorText } from '@/lib/errorText'

export function agentErrorText(error: unknown, fallback: string): string {
  return error instanceof ApiError && error.agent ? error.message : fallback
}

export function apiErrorText(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback
  return error.agent ? error.message : serverErrorText(error.status, error.message, fallback)
}
