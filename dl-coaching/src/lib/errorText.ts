export const REQUEST_FAILED_DETAIL = 'Request failed'
export const AGENT_END_URL = 'https://deutsche-deadlock-community.de/agent-login'

const SERVER_TEXT_STATUSES = new Set([400, 403, 404, 409])
const AGENT_UNAVAILABLE_RETRY_DELAYS_MS = [2_000, 5_000, 10_000, 15_000, 30_000]

export interface ParsedErrorBody {
  detail: string
  code: string | null
  agent: boolean
  category: string | null
}

export function serverErrorText(status: number, detail: string, fallback: string): string {
  if (!SERVER_TEXT_STATUSES.has(status)) return fallback
  const text = detail.trim()
  return text && text !== REQUEST_FAILED_DETAIL ? text : fallback
}

export function isAgentErrorCode(code: unknown): boolean {
  return typeof code === 'string' && code.startsWith('agent_')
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

export function parseErrorBody(body: unknown): ParsedErrorBody {
  const record = body && typeof body === 'object' ? body as Record<string, unknown> : null
  const code = typeof record?.error === 'string' && record.error.trim() ? record.error.trim() : null
  const agent = isAgentErrorCode(code)
  const message = typeof record?.message === 'string' && record.message.trim() ? record.message.trim() : null
  const detailText = typeof record?.detail === 'string' && record.detail.trim() ? record.detail.trim() : null
  const detail = (agent ? message ?? detailText : detailText ?? message) ?? REQUEST_FAILED_DETAIL
  const category = typeof record?.category === 'string' && record.category.trim() ? record.category.trim() : null
  return { detail, code, agent, category }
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

export function shouldRetryStatus(failureCount: number, status: number | null, code: string | null, maxRetries = 1): boolean {
  if (status === 401 || status === 403 || code === 'agent_session_unavailable') return false
  return failureCount < maxRetries
}

export function retryDelayForCode(attemptIndex: number, code: string | null): number {
  if (code === 'agent_session_unavailable') return agentUnavailableDelay(attemptIndex)
  return Math.min(1000 * 2 ** attemptIndex, 30_000)
}

export function refetchIntervalForKind(queryHash: string, status: string, kind: FailureKind, errorUpdateCount: number): number | false {
  if (status === 'success') repeatingSince.delete(queryHash)
  if (status !== 'error') return false
  if (kind === 'definite') repeatingSince.delete(queryHash)
  const known = repeatingSince.get(queryHash)
  const restarted = known === undefined || errorUpdateCount <= known
  if (kind === 'unavailable' && restarted) repeatingSince.set(queryHash, errorUpdateCount - 1)
  const since = repeatingSince.get(queryHash)
  return since === undefined ? false : agentUnavailableDelay(errorUpdateCount - 1 - since)
}

export function shouldRefetchOnFocusStatus(status: number | null): boolean {
  return status !== 401 && status !== 403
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
