import assert from 'node:assert/strict'
import test from 'node:test'
import { coacheeTarget, keepQueryAndHash, overviewTarget } from './redirects.ts'

test('redirects keep query and hash', () => {
  assert.equal(keepQueryAndHash('/mein-coaching', { search: '?a=1&b=2', hash: '#ziele' }), '/mein-coaching?a=1&b=2#ziele')
  assert.equal(keepQueryAndHash('/coach', { search: '', hash: '' }), '/coach')
})

test('old coachee links land on the filtered coaching list', () => {
  assert.equal(coacheeTarget('42', { search: '?x=1', hash: '#top' }), '/coach/coachings?x=1&spieler=42#top')
  assert.equal(coacheeTarget('7', { search: '?spieler=1', hash: '' }), '/coach/coachings?spieler=7')
})

test('overview sends the owner to Leitung', () => {
  assert.equal(overviewTarget(true), '/leitung')
  assert.equal(overviewTarget(false), '/coach')
})
