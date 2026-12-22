export const REQUEST_FAILED_DETAIL = 'Request failed'

const SERVER_TEXT_STATUSES = new Set([400, 403, 404, 409])

export function serverErrorText(status: number, detail: string, fallback: string): string {
  if (!SERVER_TEXT_STATUSES.has(status)) return fallback
  const text = detail.trim()
  return text && text !== REQUEST_FAILED_DETAIL ? text : fallback
}

export function isAgentErrorCode(code: unknown): boolean {
  return typeof code === 'string' && code.startsWith('agent_')
}
