export const AGENT_END_URL = 'https://deutsche-deadlock-community.de/agent-login'
export const REQUEST_FAILED_DETAIL = 'Request failed'

const AGENT_UNAVAILABLE_RETRY_DELAYS_MS = [2_000, 5_000, 10_000, 15_000, 30_000]

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly agent = false,
    readonly code: string | null = null,
    readonly category: string | null = null,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export function isAgentErrorCode(code: unknown): boolean {
  return typeof code === 'string' && code.startsWith('agent_')
}

export function isAgentRefusal(error: unknown): error is ApiError {
  return error instanceof ApiError && error.agent
}

export function isAgentUnavailable(error: unknown): error is ApiError {
  return error instanceof ApiError && error.code === 'agent_session_unavailable'
}

export function pickRefusal(errors: readonly unknown[]): ApiError | null {
  return errors.find(isAgentUnavailable) ?? errors.find(isAgentRefusal) ?? null
}

export function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404 && !error.agent
}

export const LOGOUT_UNCONFIRMED = 'Die Abmeldung wurde nicht bestätigt. Prüfe deine Verbindung und melde dich noch einmal ab.'

export function logoutFailure(error: unknown): ApiError | null {
  if (isAgentRefusal(error)) return error
  const status = error instanceof ApiError ? error.status : 0
  return status === 401 ? null : new ApiError(LOGOUT_UNCONFIRMED, status)
}

export function agentUnavailableDelay(attempt: number): number {
  const index = Math.min(Math.max(0, attempt), AGENT_UNAVAILABLE_RETRY_DELAYS_MS.length - 1)
  return AGENT_UNAVAILABLE_RETRY_DELAYS_MS[index]
}

export type FailureKind = 'unavailable' | 'temporary' | 'definite'

const repeatingSince = new Map<string, number>()

export function failureKindFor(status: number | null, code: string | null): FailureKind {
  if (code === 'agent_session_unavailable') return 'unavailable'
  if (isAgentErrorCode(code)) return 'definite'
  if (status === null || status === 408 || status === 429 || status >= 500) return 'temporary'
  return 'definite'
}

export function nextRepeatDelay(kind: FailureKind, attempt: number): number | null {
  if (kind === 'unavailable' || (kind === 'temporary' && attempt > 0)) return agentUnavailableDelay(attempt)
  return null
}

export function failureKind(error: unknown): FailureKind {
  return error instanceof ApiError ? failureKindFor(error.status, error.code) : failureKindFor(null, null)
}

export async function allOrRefusal<T extends readonly unknown[]>(requests: { [K in keyof T]: Promise<T[K]> }): Promise<T> {
  const results = await Promise.allSettled(requests)
  const failures = results.flatMap(result => result.status === 'rejected' ? [result.reason as unknown] : [])
  if (failures.length > 0) {
    throw failures.find(isAgentUnavailable) ?? failures.find(isAgentRefusal) ?? failures[0]
  }
  return results.map(result => (result as PromiseFulfilledResult<unknown>).value) as unknown as T
}

export function parseErrorBody(body: unknown): {
  detail: string
  code: string | null
  agent: boolean
  category: string | null
} {
  const record = body && typeof body === 'object' ? body as Record<string, unknown> : null
  const code = typeof record?.error === 'string' && record.error.trim() ? record.error.trim() : null
  const agent = isAgentErrorCode(code)
  const message = typeof record?.message === 'string' && record.message.trim() ? record.message.trim() : null
  const detailText = typeof record?.detail === 'string' && record.detail.trim() ? record.detail.trim() : null
  const detail = (agent ? message ?? detailText : detailText ?? message) ?? REQUEST_FAILED_DETAIL
  const category = typeof record?.category === 'string' && record.category.trim() ? record.category.trim() : null
  return { detail, code, agent, category }
}

export async function parseErrorResponse(response: Response): Promise<ApiError> {
  const body = await response.json().catch(() => null)
  const parsed = parseErrorBody(body)
  return new ApiError(parsed.detail, response.status, parsed.agent, parsed.code, parsed.category)
}

export function agentErrorText(error: unknown, fallback: string): string {
  return isAgentRefusal(error) ? error.message : fallback
}

export function agentRefusalGuidance(status: number): string {
  if (status === 401) {
    return 'Beende die Agenten-Sitzung zuerst, bevor du dich normal anmeldest oder weiterarbeitest.'
  }
  if (status === 403) {
    return 'Du kannst auf der Website weiterlesen oder die Agenten-Sitzung beenden, um dich normal anzumelden.'
  }
  if (status === 503) {
    return 'Warte einen Moment und lade die Seite neu, oder beende die Agenten-Sitzung.'
  }
  return 'Beende die Agenten-Sitzung oder versuche es später erneut.'
}

export function shouldRetryQuery(failureCount: number, error: unknown, maxRetries = 1): boolean {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403 || error.code === 'agent_session_unavailable') {
      return false
    }
  }
  return failureCount < maxRetries
}

export function queryRetryDelay(attemptIndex: number, error: unknown): number {
  if (isAgentUnavailable(error)) {
    return agentUnavailableDelay(attemptIndex)
  }
  return Math.min(1000 * 2 ** attemptIndex, 30_000)
}

export function queryRefetchInterval(queryHash: string, status: string, error: unknown, errorUpdateCount: number): number | false {
  const kind = failureKind(error)
  if (status === 'success') repeatingSince.delete(queryHash)
  if (status !== 'error') return false
  if (kind === 'definite') repeatingSince.delete(queryHash)
  const known = repeatingSince.get(queryHash)
  const restarted = known === undefined || errorUpdateCount <= known
  if (kind === 'unavailable' && restarted) repeatingSince.set(queryHash, errorUpdateCount - 1)
  const since = repeatingSince.get(queryHash)
  return since === undefined ? false : agentUnavailableDelay(errorUpdateCount - 1 - since)
}

export function shouldRefetchOnFocus(error: unknown): boolean {
  if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
    return false
  }
  return true
}

export interface StickyRefusalSnapshot<TError> {
  enabled: boolean
  status: 'pending' | 'error' | 'success'
  fetchStatus: 'fetching' | 'paused' | 'idle'
  error: TError | null
}

export interface StickyRefusalResolution<TError> {
  remembered: TError | null
  holdRefusal: boolean
  error: TError | null
}

export function resolveStickyRefusal<TError>(
  previous: TError | null,
  snapshot: StickyRefusalSnapshot<TError>,
  kindOf: (error: unknown) => FailureKind,
): StickyRefusalResolution<TError> {
  if (!snapshot.enabled) {
    return { remembered: previous, holdRefusal: false, error: snapshot.error }
  }
  if (snapshot.status === 'success') {
    return { remembered: null, holdRefusal: false, error: null }
  }
  if (snapshot.status === 'error') {
    const kind = kindOf(snapshot.error)
    if (kind === 'unavailable' || (kind === 'temporary' && previous !== null)) {
      return { remembered: snapshot.error, holdRefusal: false, error: snapshot.error }
    }
    return { remembered: null, holdRefusal: false, error: snapshot.error }
  }
  if (previous !== null && (snapshot.fetchStatus === 'fetching' || snapshot.fetchStatus === 'paused')) {
    return { remembered: previous, holdRefusal: true, error: previous }
  }
  return { remembered: null, holdRefusal: false, error: snapshot.error }
}
