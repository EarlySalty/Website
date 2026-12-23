import assert from 'node:assert/strict'
import test from 'node:test'
import {
  REQUEST_FAILED_DETAIL,
  agentRefusalGuidance,
  agentUnavailableDelay,
  failureKindFor,
  isAgentErrorCode,
  nextRepeatDelay,
  parseErrorBody,
  refetchIntervalForKind,
  resolveStickyRefusal,
  retryDelayForCode,
  serverErrorText,
  shouldRefetchOnFocusStatus,
  shouldRetryStatus,
} from './errorText.ts'

const FALLBACK = 'Das hat nicht geklappt.'

test('server text shows only for deliberate 400, 403, 404 and 409 answers', () => {
  assert.equal(serverErrorText(400, 'Bitte wähle eine gültige Spielerfahrung aus.', FALLBACK), 'Bitte wähle eine gültige Spielerfahrung aus.')
  assert.equal(serverErrorText(403, 'Nur der Spieler löscht diese Notiz.', FALLBACK), 'Nur der Spieler löscht diese Notiz.')
  assert.equal(serverErrorText(404, 'Bitte zuerst zum Scrim-Pool anmelden.', FALLBACK), 'Bitte zuerst zum Scrim-Pool anmelden.')
  assert.equal(serverErrorText(409, 'Das Team ist schon voll.', FALLBACK), 'Das Team ist schon voll.')
  for (const status of [401, 500, 502, 503]) {
    assert.equal(serverErrorText(status, 'Database error', FALLBACK), FALLBACK, String(status))
  }
})

test('empty or synthesised client detail falls back', () => {
  assert.equal(serverErrorText(400, '', FALLBACK), FALLBACK)
  assert.equal(serverErrorText(403, '   ', FALLBACK), FALLBACK)
  assert.equal(serverErrorText(400, REQUEST_FAILED_DETAIL, FALLBACK), FALLBACK)
})

test('only agent session refusals count as agent errors', () => {
  for (const code of ['agent_action_blocked', 'agent_session_invalid', 'agent_session_unavailable']) {
    assert.equal(isAgentErrorCode(code), true, code)
  }
  for (const code of ['forbidden', '', undefined, null, 403]) {
    assert.equal(isAgentErrorCode(code), false, String(code))
  }
})

test('parseErrorBody reads agent refusals from message or detail', () => {
  const fromMessage = parseErrorBody({
    error: 'agent_session_invalid',
    message: 'Die Agenten-Sitzung ist abgelaufen oder ungültig.',
  })
  assert.equal(fromMessage.agent, true)
  assert.equal(fromMessage.code, 'agent_session_invalid')
  assert.equal(fromMessage.detail, 'Die Agenten-Sitzung ist abgelaufen oder ungültig.')

  const fromDetail = parseErrorBody({
    error: 'agent_action_blocked',
    detail: 'Diese Aktion ist in Agenten-Sitzungen gesperrt.',
    category: 'social',
  })
  assert.equal(fromDetail.agent, true)
  assert.equal(fromDetail.category, 'social')
  assert.equal(fromDetail.detail, 'Diese Aktion ist in Agenten-Sitzungen gesperrt.')

  const normal = parseErrorBody({ detail: 'Nicht gefunden' })
  assert.equal(normal.agent, false)
  assert.equal(normal.detail, 'Nicht gefunden')

  const empty = parseErrorBody(null)
  assert.equal(empty.agent, false)
  assert.equal(empty.detail, REQUEST_FAILED_DETAIL)
})

test('retry stops on 401 and 403 and schedules growing pauses on agent_session_unavailable', () => {
  assert.equal(shouldRetryStatus(0, 401, 'agent_session_invalid', 2), false)
  assert.equal(shouldRetryStatus(0, 403, 'agent_action_blocked', 2), false)
  assert.equal(shouldRetryStatus(0, 503, 'agent_session_unavailable', 2), false)
  assert.equal(shouldRetryStatus(0, 500, null, 1), true)
  assert.equal(retryDelayForCode(0, 'agent_session_unavailable'), 2_000)
  assert.equal(retryDelayForCode(1, 'agent_session_unavailable'), 5_000)
  assert.equal(retryDelayForCode(0, null), 1000)
  assert.equal(agentUnavailableDelay(0), 2_000)
  assert.equal(agentUnavailableDelay(1), 5_000)
  assert.equal(agentUnavailableDelay(2), 10_000)
  assert.equal(agentUnavailableDelay(3), 15_000)
  assert.equal(agentUnavailableDelay(4), 30_000)
  assert.equal(agentUnavailableDelay(10), 30_000)
  assert.equal(shouldRefetchOnFocusStatus(401), false)
  assert.equal(shouldRefetchOnFocusStatus(403), false)
  assert.equal(shouldRefetchOnFocusStatus(503), true)
})

test('a started repeat survives ordinary temporary failures and ends on a definite answer', () => {
  assert.equal(failureKindFor(503, 'agent_session_unavailable'), 'unavailable')
  for (const status of [null, 408, 429, 500, 502, 503]) assert.equal(failureKindFor(status, null), 'temporary', String(status))
  for (const status of [400, 401, 403, 404, 409]) assert.equal(failureKindFor(status, null), 'definite', String(status))
  for (const code of ['agent_session_invalid', 'agent_action_blocked', 'agent_access_off']) {
    assert.equal(failureKindFor(503, code), 'definite', code)
  }

  assert.equal(nextRepeatDelay('unavailable', 0), 2_000)
  assert.equal(nextRepeatDelay('temporary', 0), null)
  assert.equal(nextRepeatDelay('temporary', 1), 5_000)
  assert.equal(nextRepeatDelay('definite', 3), null)

  assert.equal(refetchIntervalForKind('a', 'error', 'temporary', 1), false)
  assert.equal(refetchIntervalForKind('a', 'error', 'unavailable', 1), 2_000)
  assert.equal(refetchIntervalForKind('a', 'pending', 'temporary', 1), false)
  assert.equal(refetchIntervalForKind('a', 'error', 'temporary', 2), 5_000)
  assert.equal(refetchIntervalForKind('b', 'error', 'temporary', 2), false)
  assert.equal(refetchIntervalForKind('a', 'error', 'definite', 3), false)
  assert.equal(refetchIntervalForKind('a', 'error', 'temporary', 4), false)
  assert.equal(refetchIntervalForKind('a', 'error', 'unavailable', 5), 2_000)
  assert.equal(refetchIntervalForKind('a', 'error', 'unavailable', 6), 5_000)
  assert.equal(refetchIntervalForKind('a', 'error', 'unavailable', 6), 5_000)
  assert.equal(refetchIntervalForKind('a', 'success', 'temporary', 6), false)
  assert.equal(refetchIntervalForKind('a', 'error', 'temporary', 7), false)
  assert.equal(refetchIntervalForKind('a', 'error', 'unavailable', 8), 2_000)
  assert.equal(refetchIntervalForKind('a', 'error', 'unavailable', 1), 2_000)
})

test('guidance text has no dashes as sentence breaks', () => {
  for (const status of [401, 403, 503, 409]) {
    const text = agentRefusalGuidance(status)
    assert.ok(text.length > 10)
    assert.ok(!text.includes('—') && !text.includes('–') && !text.includes(' - '), text)
  }
})

test('sticky refusal holds 503 during in-flight repeats and drops on success, different error, or normal flow', () => {
  type Err = { status: number; code: string | null }
  const kindOf = (err: unknown) => failureKindFor((err as Err).status, (err as Err).code)
  const err503: Err = { status: 503, code: 'agent_session_unavailable' }
  const err401: Err = { status: 401, code: 'agent_session_invalid' }
  const err500: Err = { status: 500, code: null }

  const normalInitial = resolveStickyRefusal<Err>(
    null,
    { enabled: true, status: 'pending', fetchStatus: 'fetching', error: null },
    kindOf,
  )
  assert.deepEqual(normalInitial, { remembered: null, holdRefusal: false, error: null })

  const normalError = resolveStickyRefusal<Err>(
    null,
    { enabled: true, status: 'error', fetchStatus: 'idle', error: err500 },
    kindOf,
  )
  assert.deepEqual(normalError, { remembered: null, holdRefusal: false, error: err500 })

  const first503 = resolveStickyRefusal<Err>(
    null,
    { enabled: true, status: 'error', fetchStatus: 'idle', error: err503 },
    kindOf,
  )
  assert.deepEqual(first503, { remembered: err503, holdRefusal: false, error: err503 })

  const repeatInFlight = resolveStickyRefusal<Err>(
    first503.remembered,
    { enabled: true, status: 'pending', fetchStatus: 'fetching', error: null },
    kindOf,
  )
  assert.deepEqual(repeatInFlight, { remembered: err503, holdRefusal: true, error: err503 })

  const repeatPaused = resolveStickyRefusal<Err>(
    repeatInFlight.remembered,
    { enabled: true, status: 'pending', fetchStatus: 'paused', error: null },
    kindOf,
  )
  assert.deepEqual(repeatPaused, { remembered: err503, holdRefusal: true, error: err503 })

  const afterSuccess = resolveStickyRefusal<Err>(
    repeatInFlight.remembered,
    { enabled: true, status: 'success', fetchStatus: 'idle', error: null },
    kindOf,
  )
  assert.deepEqual(afterSuccess, { remembered: null, holdRefusal: false, error: null })

  const after401 = resolveStickyRefusal<Err>(
    repeatInFlight.remembered,
    { enabled: true, status: 'error', fetchStatus: 'idle', error: err401 },
    kindOf,
  )
  assert.deepEqual(after401, { remembered: null, holdRefusal: false, error: err401 })

  const during500 = resolveStickyRefusal<Err>(
    repeatInFlight.remembered,
    { enabled: true, status: 'error', fetchStatus: 'idle', error: err500 },
    kindOf,
  )
  assert.deepEqual(during500, { remembered: err500, holdRefusal: false, error: err500 })

  const disabled = resolveStickyRefusal<Err>(
    first503.remembered,
    { enabled: false, status: 'pending', fetchStatus: 'idle', error: null },
    kindOf,
  )
  assert.deepEqual(disabled, { remembered: err503, holdRefusal: false, error: null })
})
