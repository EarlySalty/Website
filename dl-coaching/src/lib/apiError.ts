import { ApiError } from '@/api/client'
import { serverErrorText } from '@/lib/errorText'

export function apiErrorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? serverErrorText(error.status, error.message, fallback) : fallback
}
