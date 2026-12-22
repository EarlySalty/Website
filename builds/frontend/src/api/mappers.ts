import type {
  Announcement, Build, Hero, Item, PatchNote, Report, TierHistoryEntry, TierList, User,
} from '@/types'

export type Raw = Record<string, unknown>

const text = (value: unknown): string => (value === null || value === undefined ? '' : String(value))

const count = (value: unknown): number => (typeof value === 'number' ? value : 0)

const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])

const record = (value: unknown): Raw =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {}

function assetUrl(value: unknown, base: string): string {
  const path = text(value)
  return path.startsWith('/') && !path.startsWith('//') ? `${base.replace(/\/$/, '')}${path}` : path
}

export function toHero(raw: Raw, base: string): Hero {
  return {
    id: text(raw.id),
    name: text(raw.name),
    tier: text(raw.tier) as Hero['tier'],
    role: text(raw.role),
    imageUrl: assetUrl(raw.image_url, base),
    abilities: list(raw.abilities),
    stats: record(raw.stats) as unknown as Hero['stats'],
  }
}

export function toBuild(raw: Raw): Build {
  return {
    id: text(raw.id),
    heroId: text(raw.hero_id),
    name: text(raw.name),
    authorId: text(raw.author_id),
    authorName: text(raw.author_name),
    description: text(raw.description),
    abilityOrder: list(raw.ability_order_json),
    items: list(raw.items_json),
    upvotes: count(raw.upvotes),
    downvotes: count(raw.downvotes),
    status: text(raw.status) as Build['status'],
    createdAt: text(raw.created_at),
  }
}

export function toItem(raw: Raw, base: string): Item {
  return {
    id: text(raw.id),
    name: text(raw.name),
    type: text(raw.type) as Item['type'],
    stats: record(raw.stats_json) as Item['stats'],
    imageUrl: assetUrl(raw.image_url, base),
  }
}

export function toTierList(raw: Raw): TierList {
  const tiers = Object.entries(record(raw.tiers_json)).map(([tier, heroIds]) => [tier, list<string>(heroIds)])
  return {
    id: text(raw.id),
    name: text(raw.name),
    ownerId: text(raw.owner_id),
    ownerName: text(raw.owner_name),
    isPublic: raw.is_public === true,
    secretCode: text(raw.secret_code) || undefined,
    tiers: Object.fromEntries(tiers),
    forkedFrom: text(raw.forked_from) || undefined,
    createdAt: text(raw.created_at),
  }
}

export function toPatchNote(raw: Raw): PatchNote {
  return {
    id: text(raw.id),
    title: text(raw.title),
    content: text(raw.content),
    version: text(raw.version),
    createdAt: text(raw.created_at),
  }
}

export function toHistoryEntry(raw: Raw): TierHistoryEntry {
  return {
    id: text(raw.id),
    heroId: text(raw.hero_id),
    heroName: text(raw.hero_name),
    oldTier: text(raw.old_tier),
    newTier: text(raw.new_tier),
    changedBy: text(raw.changed_by),
    changedAt: text(raw.changed_at),
  }
}

export function toReport(raw: Raw): Report {
  return {
    id: text(raw.id),
    buildId: text(raw.build_id),
    buildName: text(raw.build_name),
    reporterId: text(raw.reporter_id),
    reporterName: text(raw.reporter_name),
    reason: text(raw.reason),
    status: text(raw.status) as Report['status'],
    createdAt: text(raw.created_at),
  }
}

export function toAnnouncement(raw: Raw): Announcement {
  return {
    id: text(raw.id),
    message: text(raw.message),
    isActive: raw.is_active === true,
    createdAt: text(raw.created_at),
  }
}

export function toListedUser(raw: Raw): User {
  return {
    id: text(raw.id),
    username: text(raw.username),
    displayName: text(raw.display_name),
    avatarUrl: text(raw.avatar_url),
    role: text(raw.role) as User['role'],
  }
}
