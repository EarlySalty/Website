import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  toAnnouncement, toBuild, toHero, toHistoryEntry, toItem, toListedUser, toPatchNote, toReport, toTierList,
} from './mappers.ts'

const createdAt = '2026-04-07T01:29:25+00:00'

test('hero answer keeps the portrait below the app base', () => {
  const stats = { armor: 20, damage: 45, health: 300, speed: 280 }
  const hero = toHero({ abilities: [], abilities_json: [], id: 'h1', image_url: '/heroes-img/Abrams.png', name: 'Abrams', role: 'Tank', stats, stats_json: stats, tier: 'A' }, '/builds/')
  assert.deepEqual(hero, { id: 'h1', name: 'Abrams', tier: 'A', role: 'Tank', imageUrl: '/builds/heroes-img/Abrams.png', abilities: [], stats })
  assert.equal(toHero({ image_url: 'https://example.org/a.png' }, '/builds/').imageUrl, 'https://example.org/a.png')
  assert.equal(toHero({ image_url: null }, '/builds/').imageUrl, '')
})

test('build answer maps the snake case columns', () => {
  const items = [{ itemId: 'i5', itemName: 'Kappa', slot: 1 }]
  const build = toBuild({ ability_order_json: [2, 1], author_id: 'a1', author_name: 'Autor', created_at: createdAt, description: 'Burst', downvotes: 4, hero_id: 'h23', id: 'b3', items_json: items, name: 'Kappa + Shadow', status: 'verified', upvotes: 52 })
  assert.deepEqual(build, { id: 'b3', heroId: 'h23', name: 'Kappa + Shadow', authorId: 'a1', authorName: 'Autor', description: 'Burst', abilityOrder: [2, 1], items, upvotes: 52, downvotes: 4, status: 'verified', createdAt })
  const empty = toBuild({ ability_order_json: null, items_json: null, created_at: null, description: null })
  assert.deepEqual([empty.abilityOrder, empty.items, empty.createdAt, empty.description], [[], [], '', ''])
})

test('tier list answer maps tiers, owner and secret code', () => {
  const answer = { created_at: createdAt, forked_from: null, id: 'tl1', is_public: true, name: 'Liste', owner_id: 'admin', owner_name: 'Admin', tiers_json: { 'S+': ['h21'], D: [] } }
  assert.deepEqual(toTierList(answer), { id: 'tl1', name: 'Liste', ownerId: 'admin', ownerName: 'Admin', isPublic: true, secretCode: undefined, tiers: { 'S+': ['h21'], D: [] }, forkedFrom: undefined, createdAt })
  assert.equal(toTierList({ ...answer, is_public: false, secret_code: 'geheim' }).secretCode, 'geheim')
  assert.deepEqual(toTierList({ ...answer, tiers_json: null }).tiers, {})
})

test('item answer maps image and stats', () => {
  const item = toItem({ id: 'i1', name: 'Kappa', type: 'weapon', stats_json: { damage: 4 }, image_url: '/items/kappa.png' }, '/')
  assert.deepEqual(item, { id: 'i1', name: 'Kappa', type: 'weapon', stats: { damage: 4 }, imageUrl: '/items/kappa.png' })
})

test('patch note answer maps the date', () => {
  const note = toPatchNote({ content: 'Start', created_at: createdAt, id: 'pn1', title: 'Patch 1.0', version: '1.0.0' })
  assert.equal(note.createdAt, createdAt)
  assert.equal(toPatchNote({ id: 'pn2', created_at: null }).createdAt, '')
})

test('history answer maps the hero and tier columns', () => {
  const entry = toHistoryEntry({ id: 't1', hero_id: 'h1', hero_name: 'Abrams', old_tier: 'B', new_tier: 'A', changed_by: 'admin', changed_at: createdAt })
  assert.deepEqual(entry, { id: 't1', heroId: 'h1', heroName: 'Abrams', oldTier: 'B', newTier: 'A', changedBy: 'admin', changedAt: createdAt })
})

test('report answer maps the joined build name', () => {
  const report = toReport({ id: 'r1', build_id: 'b3', build_name: 'Kappa', reporter_id: null, reporter_name: null, reason: 'Spam', status: 'open', created_at: null })
  assert.deepEqual(report, { id: 'r1', buildId: 'b3', buildName: 'Kappa', reporterId: '', reporterName: '', reason: 'Spam', status: 'open', createdAt: '' })
})

test('announcement answer maps the active flag', () => {
  assert.deepEqual(toAnnouncement({ id: 'n1', message: 'Hallo', is_active: true, created_at: '' }), { id: 'n1', message: 'Hallo', isActive: true, createdAt: '' })
})

test('user list answer maps the display columns', () => {
  const user = toListedUser({ id: 42, username: 'test', display_name: 'Testkonto', avatar_url: null, role: 'user' })
  assert.deepEqual(user, { id: '42', username: 'test', displayName: 'Testkonto', avatarUrl: '', role: 'user' })
})
