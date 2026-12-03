import type { H3Event } from 'h3'
import { db, schema } from '@nuxthub/db'
import { and, count, eq, gte, lt, or } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { isoDate, likeContains, recordedActionCallerOf } from '@frigear-nu/module-kit/server'
import { newId } from '@frigear-nu/module-kit/id'
import type { RecordActionInput, RecordedAction, RecordedActionId } from '@frigear-nu/module-kit/server'
import type { AuditActorDto, AuditCredential, AuditDownloadInput, AuditEntryDto, AuditEntryInput, AuditKind, AuditRuntimeConfig } from '../../../types'
import { AUDIT_LISTENER } from '../../utils/kinds'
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

/**
 * Makes sure the caller of `event` is on its auth context (`getAuth` resolves the cookie session lazily), so a recorded
 * action names them even when the route has not authorized yet. A failing lookup is logged: the action is recorded
 * without an actor.
 */
async function auditResolveCaller(event: H3Event | undefined): Promise<void> {
  if (!event) return
  try {
    const principal = await getAuth(event)
    const context = (event.context ||= {} as H3Event['context'])
    if (principal && !context.auth) context.auth = principal
  }
  catch (error) {
    console.error('[audit-log] the caller could not be read', error)
  }
}

/** Who called and how, from the auth context of `event` (`getAuth`): the user's id and the credential kind. */
export async function auditCallerOf(event: H3Event | undefined): Promise<{ actorId: string | null, credential: AuditCredential }> {
  await auditResolveCaller(event)
  return recordedActionCallerOf(event)
}

/**
 * Writes a recorded action (`recordAction` of `@frigear-nu/module-kit`) as one entry, without its target's label (the
 * log keeps it for good), and calls the `audit:recorded` Nitro hook. `null` when it could not be written (logged, never
 * thrown). The audit log's action listener (`runtime/server/listener.ts`).
 */
export async function writeAuditAction(action: RecordedAction): Promise<AuditEntryDto | null> {
  let entry: AuditEntryDto
  try {
    const [row] = await db.insert(schema.auditLog).values({
      id: newId('aud'),
      action: action.action,
      kind: action.kind,
      module: action.module,
      actorId: action.actorId,
      credential: action.credential,
      targetType: action.target?.type ?? null,
      targetId: action.target?.id ?? null,
      data: action.data ?? null,
    }).returning()
    entry = toAuditEntryDto(row!)
  }
  catch (error) {
    console.error(`[audit-log] could not record "${action.action}"`, error)
    return null
  }
  try {
    await useNitroApp().hooks.callHook('audit:recorded', { entry })
  }
  catch (error) {
    console.error(`[audit-log] an audit:recorded listener failed for "${action.action}"`, error)
  }
  return entry
}

/** Records `input` through `recordAction`, so every listener gets it, and answers the audit log's own entry. */
async function recordThroughActions(event: H3Event | undefined, input: AuditEntryInput): Promise<AuditEntryDto | null> {
  const recorded: RecordActionInput = { kind: input.kind, module: input.module, target: input.target ?? null, data: input.data ?? null }
  if (input.actorId !== undefined) recorded.actorId = input.actorId
  const action = input.action as RecordedActionId
  if (event) await auditResolveCaller(event)
  const { results } = event ? await recordAction(event, action, recorded) : await recordSystemAction(action, recorded)
  return (results[AUDIT_LISTENER] as AuditEntryDto | null | undefined) ?? null
}

/**
 * Records that the caller of `event` did something, through `recordAction` of `@frigear-nu/module-kit` (so the activity
 * feed and any other listener get it too). New code calls `recordAction` with a catalogued action (`registerActions`);
 * this stays for code that names the kind and module itself. A failure is logged and never fails the request. Answers
 * the stored entry, or `null` when it was not written.
 *
 *     await recordAudit(event, { action: 'teams.member.removed', kind: 'change', module: 'teams', target: { type: 'team', id: team.id } })
 */
export function recordAudit(event: H3Event, input: AuditEntryInput): Promise<AuditEntryDto | null> {
  return recordThroughActions(event, input)
}

/** Records something the system did, without a request: a task, a webhook (`recordSystemAction`). The actor is `null` unless given. */
export function recordSystemAudit(input: AuditEntryInput): Promise<AuditEntryDto | null> {
  return recordThroughActions(undefined, input)
}

/**
 * Records a download (`kind: 'download'`) with the same `data` for every module: `{ format, rowCount, filters }`. Every
 * route that sends people's data as a file records one; new code calls `recordAction` with a catalogued `download`
 * action and that `data`. Keep free-text search terms out of `filters`.
 *
 *     await recordDownload(event, { action: 'subscriptions.members.exported', module: 'subscriptions', format: 'csv', rowCount: rows.length, filters })
 */
export function recordDownload(event: H3Event, input: AuditDownloadInput): Promise<AuditEntryDto | null> {
  return recordThroughActions(event, {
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
    await recordSystemAction('audit.pruned', { data: { count: deleted, days, before: before.toISOString() } })
  }
  return { deleted, before: before.toISOString() }
}
