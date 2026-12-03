import type { H3Event } from 'h3'
import { db, schema } from '@nuxthub/db'
import { and, count, eq, gte, lt, or } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { isoDate, likeContains } from '@frigear-nu/module-kit/server'
import { newId } from '@frigear-nu/module-kit/id'
import type { AuditActorDto, AuditCredential, AuditDownloadInput, AuditEntryDto, AuditEntryInput, AuditKind, AuditRuntimeConfig } from '../../../types'
import { AUDIT_MODULE } from '../../utils/kinds'
import type { AuditFilterQuery } from './audit-schemas'
import { auditDateRange } from './audit-schemas'

const DAY_MS = 24 * 60 * 60 * 1000

/** A row of `audit_log`. */
export type AuditLogRow = typeof schema.auditLog.$inferSelect

/** An entry as `audit:pii` holders get it; `actor` is the user the row names, when they still exist. */
export function toAuditEntryDto(row: AuditLogRow, actor: AuditActorDto | null = null): AuditEntryDto {
  return {
    id: row.id,
    action: row.action,
    kind: row.kind as AuditKind,
    module: row.module,
    actorId: row.actorId ?? null,
    actor,
    credential: row.credential as AuditCredential,
    targetType: row.targetType ?? null,
    targetId: row.targetId ?? null,
    data: row.data ?? null,
    createdAt: isoDate(row.createdAt),
  }
}

/** The names of the actors among `ids`, by id, in one batch (`loadUserRefs` of `@frigear-nu/users`). */
export async function auditActorRefs(ids: Array<string | null | undefined>): Promise<Map<string, AuditActorDto>> {
  const refs = new Map<string, AuditActorDto>()
  for (const ref of (await loadUserRefs(ids)).values()) refs.set(String(ref.id), { id: ref.id, name: ref.name })
  return refs
}

/** Who called and how, from the auth context of `event` (`getAuth`): the user's id and the credential kind. */
export async function auditCallerOf(event: H3Event | undefined): Promise<{ actorId: string | null, credential: AuditCredential }> {
  if (!event) return { actorId: null, credential: 'system' }
  const principal = await getAuth(event)
  if (!principal?.user) return { actorId: null, credential: 'anonymous' }
  const credential: AuditCredential = principal.kind === 'user-token' ? 'token' : principal.kind === 'oauth' ? 'oauth' : 'session'
  return { actorId: String(principal.user.id), credential }
}

/** Writes one entry; `null` when it could not be written (logged, never thrown). */
async function writeAudit(event: H3Event | undefined, input: AuditEntryInput): Promise<AuditEntryDto | null> {
  let entry: AuditEntryDto
  try {
    const caller = await auditCallerOf(event)
    const actorId = input.actorId === undefined ? caller.actorId : input.actorId === null ? null : String(input.actorId)
    const [row] = await db.insert(schema.auditLog).values({
      id: newId('aud'),
      action: input.action,
      kind: input.kind,
      module: input.module,
      actorId,
      credential: caller.credential,
      targetType: input.target?.type ?? null,
      targetId: input.target ? String(input.target.id) : null,
      data: input.data ?? null,
    }).returning()
    entry = toAuditEntryDto(row!)
  }
  catch (error) {
    console.error(`[audit-log] could not record "${input.action}"`, error)
    return null
  }
  try {
    await useNitroApp().hooks.callHook('audit:recorded', { entry })
  }
  catch (error) {
    console.error(`[audit-log] an audit:recorded listener failed for "${input.action}"`, error)
  }
  return entry
}

/**
 * Records that the caller of `event` did something: the actor and how they called (session, token, OAuth) come from the
 * request's auth context. A failure is logged and never fails the request, since the action it records has happened.
 * Calls the `audit:recorded` Nitro hook with the stored entry. Answers the entry, or `null` when it was not written.
 *
 *     await recordAudit(event, { action: 'teams.member.removed', kind: 'change', module: 'teams', target: { type: 'team', id: team.id } })
 */
export function recordAudit(event: H3Event, input: AuditEntryInput): Promise<AuditEntryDto | null> {
  return writeAudit(event, input)
}

/** Records something the system did, without a request: a task, a webhook. The actor is `null` unless given. */
export function recordSystemAudit(input: AuditEntryInput): Promise<AuditEntryDto | null> {
  return writeAudit(undefined, input)
}

/**
 * Records a download (`kind: 'download'`) with the same `data` for every module: `{ format, rowCount, filters }`. Every
 * route that sends people's data as a file calls it. Keep free-text search terms out of `filters`.
 *
 *     await recordDownload(event, { action: 'subscriptions.members.exported', module: 'subscriptions', format: 'csv', rowCount: rows.length, filters })
 */
export function recordDownload(event: H3Event, input: AuditDownloadInput): Promise<AuditEntryDto | null> {
  return writeAudit(event, {
    action: input.action,
    kind: 'download',
    module: input.module,
    target: input.target,
    data: { ...input.data, format: input.format, rowCount: input.rowCount, filters: input.filters ?? {} },
  })
}

/** The `where` of the list and the export: every filter that is set, and `q` on the action or the target id. */
export function auditWhere(query: AuditFilterQuery): SQL | undefined {
  const log = schema.auditLog
  const conditions: (SQL | undefined)[] = []
  if (query.kind) conditions.push(eq(log.kind, query.kind))
  if (query.module) conditions.push(eq(log.module, query.module))
  if (query.action) conditions.push(eq(log.action, query.action))
  if (query.actorId) conditions.push(eq(log.actorId, query.actorId))
  const { from, before } = auditDateRange(query)
  if (from) conditions.push(gte(log.createdAt, from))
  if (before) conditions.push(lt(log.createdAt, before))
  if (query.q) conditions.push(or(likeContains(log.action, query.q), likeContains(log.targetId, query.q)))
  return conditions.length ? and(...conditions) : undefined
}

/** The filters an export applied, for its own entry: the search term itself is left out (`searched: true`). */
export function auditExportFilters(query: AuditFilterQuery): Record<string, unknown> {
  const { q, ...filters } = query
  const applied: Record<string, unknown> = Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== undefined && value !== ''))
  if (q) applied.searched = true
  return applied
}

/**
 * Deletes the entries older than `days` (`auditLog.retentionDays` unless given) and records the prune
 * (`audit.pruned`, with the count and the cutoff) when it removed any. Does nothing without a retention period.
 */
export async function auditPrune(options: { now?: Date, days?: number } = {}): Promise<{ deleted: number, before: string | null }> {
  const config = useRuntimeConfig().auditLog as AuditRuntimeConfig | undefined
  const days = Math.floor(options.days ?? Number(config?.retentionDays ?? 0))
  if (!Number.isFinite(days) || days <= 0) return { deleted: 0, before: null }
  const before = new Date((options.now ?? new Date()).getTime() - days * DAY_MS)
  const where = lt(schema.auditLog.createdAt, before)
  const [totals] = await db.select({ total: count() }).from(schema.auditLog).where(where)
  const deleted = Number(totals?.total ?? 0)
  if (deleted) {
    await db.delete(schema.auditLog).where(where)
    await recordSystemAudit({ action: 'audit.pruned', kind: 'change', module: AUDIT_MODULE, data: { count: deleted, days, before: before.toISOString() } })
  }
  return { deleted, before: before.toISOString() }
}
