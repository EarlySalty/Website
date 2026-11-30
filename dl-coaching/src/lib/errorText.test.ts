import assert from 'node:assert/strict'
import test from 'node:test'
import { REQUEST_FAILED_DETAIL, serverErrorText } from './errorText.ts'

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
