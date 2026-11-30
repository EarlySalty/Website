import assert from 'node:assert/strict'
import test from 'node:test'
import { percent } from './numbers.ts'

test('percent treats every value as a fraction from 0 to 1', () => {
  assert.equal(percent(0), '0 %')
  assert.equal(percent(0.537), '54 %')
  assert.equal(percent(1), '100 %')
})

test('percent shows a placeholder without a value', () => {
  assert.equal(percent(null), 'Keine Daten')
  assert.equal(percent(undefined), 'Keine Daten')
})
