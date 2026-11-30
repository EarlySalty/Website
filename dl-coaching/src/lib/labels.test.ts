import assert from 'node:assert/strict'
import test from 'node:test'
import { REQUEST_STATUS, SESSION_STATUS, TIMES, label, labelList } from './labels.ts'

test('known keys render their German label', () => {
  assert.equal(label(SESSION_STATUS, 'survey_completed'), 'Abgeschlossen')
  assert.equal(label(REQUEST_STATUS, 'matched'), 'Angenommen')
})

test('unknown keys render as the key', () => {
  assert.equal(label(SESSION_STATUS, 'paused'), 'paused')
  assert.equal(label(TIMES, 'toString'), 'toString')
  assert.deepEqual(labelList(TIMES, ['flexibel', 'nachts']), ['Flexibel', 'nachts'])
})

test('every request status a writer stores has a German label', () => {
  for (const status of ['pending', 'analyzing', 'analyzed', 'matched', 'completed', 'cancelled', 'invalid']) {
    assert.notEqual(label(REQUEST_STATUS, status), status)
  }
  assert.equal(label(REQUEST_STATUS, 'pending'), 'Offen')
  assert.equal(label(REQUEST_STATUS, 'analyzing'), 'Offen')
})
