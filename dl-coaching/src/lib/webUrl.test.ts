import assert from 'node:assert/strict'
import test from 'node:test'
import { webUrl } from './webUrl.ts'

test('only http and https links survive as href', () => {
  assert.equal(webUrl('https://twitch.tv/coach'), 'https://twitch.tv/coach')
  assert.equal(webUrl(' HTTP://twitch.tv/coach '), 'HTTP://twitch.tv/coach')
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'twitch.tv/coach', 'https://', '', null, undefined]) {
    assert.equal(webUrl(bad), null, String(bad))
  }
})
