import type { H3Event } from 'h3'
import { db, schema } from '@nuxthub/db'
import { and, count, desc, eq, inArray, lt, or } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { chunkParams, isoDate } from '@frigear-nu/module-kit/server'
import type { RecordedAction } from '@frigear-nu/module-kit/server'
import { newId } from '@frigear-nu/module-kit/id'
import { actions as catalogue } from '#recorded-actions'
import type { ActivityActorDto, ActivityItemDto, ActivityPageDto, ActivityRuntimeConfig, ActivityScope } from '../../../types'
import { ACTIVITY_DEFAULT_RETENTION_DAYS, ACTIVITY_KIND_ICONS, activityScopeKey, groupActivity, parseActivityScopeKey } from '../../utils/feed'
import type { ActivityGroup } from '../../utils/feed'

const DAY_MS = 24 * 60 * 60 * 1000
/** Scopes per statement: a pair binds at most two values, so D1's limit of 100 holds with room for the rest. */
const SCOPES_PER_QUERY = 40

/** A row of `activity_entries`. */
export type ActivityEntryRow = typeof schema.activityEntries.$inferSelect

/**
 * Stores a recorded action whose catalogue entry has `feed: true`, with its scopes. Anything else is left out: the
 * feed is curated. Answers the entry's id, or `null` when it was not stored.
 */
export async function activityStore(action: RecordedAction): Promise<string | null> {
  if (!action.feed) return null
  const id = newId('act')
  await db.insert(schema.activityEntries).values({
    id,
    action: action.action,
    module: action.module,
    actorId: action.actorId,
    targetType: action.target?.type ?? null,
    targetId: action.target?.id ?? null,
    targetLabel: action.target?.label ?? null,
    createdAt: action.at,
  })
  const seen = new Set<string>()
  const scopes = action.scopes.filter((scope) => {
    const key = activityScopeKey(scope.type, scope.id)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  for (const chunk of chunkParams(scopes, 30)) {
    await db.insert(schema.activityScopes).values(chunk.map(scope => ({ entryId: id, scopeType: scope.type, scopeId: scope.id })))
  }
  return id
}

/**
 * The scopes `user` belongs to, as `type:id` keys: their own (`user:<id>`) and whatever the `activity:scopes:resolve`
 * providers add (their teams, the operations they take part in). Fails closed: a hook that throws leaves only the
 * user's own scope.
 */
export async function activityScopesOf(event: H3Event, user: { id: string | number }): Promise<Set<string>> {
  const scopes = new Set<string>()
  try {
    await useNitroApp().hooks.callHook('activity:scopes:resolve', { event, user, scopes })
  }
  catch (error) {
    console.error('[activity] the scopes of a user could not be resolved; the feed shows only their own entries', error)
    scopes.clear()
  }
  scopes.add(activityScopeKey('user', user.id))
  return scopes
}

/** The `where` that matches entries in any of `scopes` (one `IN` per type). */
function scopesWhere(scopes: ActivityScope[]): SQL | undefined {
  const byType = new Map<string, string[]>()
  for (const scope of scopes) byType.set(scope.type, [...byType.get(scope.type) ?? [], scope.id])
  const scope = schema.activityScopes
  return or(...[...byType].map(([type, ids]) => and(eq(scope.scopeType, type), inArray(scope.scopeId, ids))))
}

/** Where a page of the feed starts: after the entry it names, in the feed's order (newest first, then by id). */
export interface ActivityCursor {
  createdAt: Date
  id: string
}

/** A page's `next`: the last entry it showed, as `<epoch ms>.<id>`. */
export function activityCursorOf(row: { createdAt: Date, id: string }): string {
  return `${row.createdAt.getTime()}.${row.id}`
}

/** A `before` query back as a cursor; `null` when it is not one. */
export function parseActivityCursor(value: string | undefined): ActivityCursor | null {
  if (!value) return null
  const at = value.indexOf('.')
  const time = Number(value.slice(0, at))
  if (at <= 0 || !Number.isSafeInteger(time) || at === value.length - 1) return null
  return { createdAt: new Date(time), id: value.slice(at + 1) }
}

/**
 * Up to `limit` entries, newest first, after `before`: every entry (`scopes` is `null`, for staff) or those in any of
 * `scopes`. A long list of scopes is read in parts and merged, so no statement binds more than D1 allows.
 */
export async function activityRows(scopes: string[] | null, options: { limit: number, before?: ActivityCursor | null }): Promise<ActivityEntryRow[]> {
  const entries = schema.activityEntries
  const cursor = options.before
  // Entries recorded in the same second share a timestamp: the id breaks the tie, as in the order.
  const before = cursor
    ? or(lt(entries.createdAt, cursor.createdAt), and(eq(entries.createdAt, cursor.createdAt), lt(entries.id, cursor.id)))
    : undefined
  const order = [desc(entries.createdAt), desc(entries.id)]
  if (scopes === null) return db.select().from(entries).where(before).orderBy(...order).limit(options.limit)

  const parsed = scopes.map(parseActivityScopeKey).filter((scope): scope is ActivityScope => scope !== null)
  const rows = new Map<string, ActivityEntryRow>()
  for (const chunk of chunkParams(parsed, SCOPES_PER_QUERY)) {
    const inScope = db.select({ id: schema.activityScopes.entryId }).from(schema.activityScopes).where(scopesWhere(chunk))
    const found = await db.select().from(entries).where(and(inArray(entries.id, inScope), before)).orderBy(...order).limit(options.limit)
    for (const row of found) rows.set(row.id, row)
  }
  return [...rows.values()]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
    .slice(0, options.limit)
}

/** The names of the actors among `ids`, by id, in one batch (`loadUserRefs` of `@frigear-nu/users`). */
export async function activityActorRefs(ids: Array<string | null | undefined>): Promise<Map<string, ActivityActorDto>> {
  const refs = new Map<string, ActivityActorDto>()
  for (const ref of (await loadUserRefs(ids)).values()) refs.set(String(ref.id), { id: ref.id, name: ref.name })
  return refs
}

/** One line of the feed: a group of entries (newest first) with the catalogue's icon and label key. */
export function toActivityItemDto(group: ActivityGroup<ActivityEntryRow>, actors: Map<string, ActivityActorDto>): ActivityItemDto {
  const newest = group.entries[0]!
  const oldest = group.entries[group.entries.length - 1]!
  const entry = catalogue[newest.action]
  const single = group.entries.length === 1
  return {
    id: newest.id,
    action: newest.action,
    module: newest.module,
    icon: entry?.icon ?? ACTIVITY_KIND_ICONS[entry?.kind ?? 'other'] ?? ACTIVITY_KIND_ICONS.other!,
    labelKey: entry?.labelKey ?? `audit.actions.${newest.action}`,
    actor: newest.actorId ? actors.get(newest.actorId) ?? null : null,
    target: single && newest.targetType && newest.targetId ? { type: newest.targetType, id: newest.targetId, label: newest.targetLabel ?? null } : null,
    count: group.entries.length,
    createdAt: isoDate(newest.createdAt)!,
    since: isoDate(oldest.createdAt)!,
  }
}

/**
 * One page of the feed: `limit` lines, repeats grouped. Reads a few more rows than lines, and stops before a group the
 * rows may have cut off, so a group is never split across pages unless it is longer than a whole read.
 */
export async function activityPage(scopes: string[] | null, options: { limit: number, before?: ActivityCursor | null }): Promise<ActivityPageDto> {
  const read = options.limit * 4
  const rows = await activityRows(scopes, { limit: read, before: options.before })
  let groups = groupActivity(rows, { limit: options.limit })
  const used = groups.reduce((total, group) => total + group.entries.length, 0)
  // The read was full and every row went into the page: the last group may go on past it. Leave it for the next page,
  // unless it is the only one.
  if (rows.length === read && used === rows.length && groups.length > 1) groups = groups.slice(0, -1)
  const consumed = groups.flatMap(group => group.entries)
  const last = consumed[consumed.length - 1]
  const more = rows.length > consumed.length || rows.length === read
  const actors = await activityActorRefs(consumed.map(row => row.actorId))
  return {
    items: groups.map(group => toActivityItemDto(group, actors)),
    next: more && last ? activityCursorOf(last) : null,
  }
}

/**
 * Deletes the entries older than `days` (`activity.retentionDays` unless given) and their scopes. Does nothing without
 * a retention period.
 */
export async function activityPrune(options: { now?: Date, days?: number } = {}): Promise<{ deleted: number, before: string | null }> {
  const config = useRuntimeConfig().activity as ActivityRuntimeConfig | undefined
  const days = Math.floor(options.days ?? Number(config?.retentionDays ?? ACTIVITY_DEFAULT_RETENTION_DAYS))
  if (!Number.isFinite(days) || days <= 0) return { deleted: 0, before: null }
  const before = new Date((options.now ?? new Date()).getTime() - days * DAY_MS)
  const where = lt(schema.activityEntries.createdAt, before)
  const [totals] = await db.select({ total: count() }).from(schema.activityEntries).where(where)
  const deleted = Number(totals?.total ?? 0)
  if (deleted) {
    // Scopes first: not every database enforces the cascade (sqlite needs `foreign_keys` on).
    const old = db.select({ id: schema.activityEntries.id }).from(schema.activityEntries).where(where)
    await db.delete(schema.activityScopes).where(inArray(schema.activityScopes.entryId, old))
    await db.delete(schema.activityEntries).where(where)
  }
  return { deleted, before: before.toISOString() }
}
