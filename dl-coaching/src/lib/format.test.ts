import assert from 'node:assert/strict'
import test from 'node:test'
import { fmtDate, parseUtc } from './format.ts'

test('date-only values stay on their calendar day', () => {
  const d = parseUtc('2026-12-01')
  assert.ok(d)
  assert.deepEqual([d.getFullYear(), d.getMonth(), d.getDate()], [2026, 11, 1])
  assert.match(fmtDate('2026-12-01'), /^01\./)
})

test('timestamps without zone are still read as UTC', () => {
  assert.equal(parseUtc('2026-12-01 18:00:00')?.toISOString(), '2026-12-01T18:00:00.000Z')
})
