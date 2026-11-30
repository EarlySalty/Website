import assert from 'node:assert/strict'
import test from 'node:test'
import { dateOnly, validateProfileRanges } from './coachProfile.ts'

const empty = { rankMin: '', rankMax: '', vacationFrom: '', vacationUntil: '' }

test('rank range must follow RANKS order', () => {
  assert.deepEqual(Object.keys(validateProfileRanges({ ...empty, rankMin: 'Oracle', rankMax: 'Seeker' })), ['rank'])
  assert.deepEqual(validateProfileRanges({ ...empty, rankMin: 'Seeker', rankMax: 'Oracle' }), {})
  assert.deepEqual(validateProfileRanges({ ...empty, rankMin: 'Oracle', rankMax: 'Oracle' }), {})
})

test('vacation needs both dates and until not before from', () => {
  assert.deepEqual(Object.keys(validateProfileRanges({ ...empty, vacationFrom: '2026-12-01' })), ['vacation'])
  assert.deepEqual(Object.keys(validateProfileRanges({ ...empty, vacationFrom: '2026-12-10', vacationUntil: '2026-12-01' })), ['vacation'])
  assert.deepEqual(validateProfileRanges({ ...empty, vacationFrom: '2026-12-01', vacationUntil: '2026-12-01' }), {})
  assert.deepEqual(validateProfileRanges(empty), {})
})

test('dateOnly trims timestamps to the date input format', () => {
  assert.equal(dateOnly('2026-12-01T00:00:00Z'), '2026-12-01')
  assert.equal(dateOnly(null), '')
})
