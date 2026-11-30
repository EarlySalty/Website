import { ApiError } from '@/api/client'

export function writeErrorText(error: unknown, fallback: string): string {
  return error instanceof ApiError && error.status === 403 ? error.message : fallback
}
