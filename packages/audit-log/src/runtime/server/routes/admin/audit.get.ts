import { db, schema } from '@nuxthub/db'
import { count } from 'drizzle-orm'
import { orderByQuery, pageRange, paginate } from '@frigear-nu/module-kit/server'
import type { Page } from '@frigear-nu/module-kit/server'
import { auditAccess } from '../../../access'
import type { AuditEntryDto } from '../../../../types'

// The log, newest first, one page at a time: by kind, module, action, actor and date, and `q` on the action or the
// target id. `audit:pii` (sensitive: a wildcard never reaches it). No record policy, so the list is every entry.
export default defineEventHandler(async (event): Promise<Page<AuditEntryDto>> => {
  await authorize(event, auditAccess.permissions.pii)
  const query = await getValidatedQuery(event, auditListQuery.parse)
  const log = schema.auditLog
  const where = auditWhere(query)
  const { limit, offset } = pageRange(query)
  const [rows, [totals]] = await Promise.all([
    db.select().from(log).where(where)
      .orderBy(...orderByQuery({ createdAt: log.createdAt }, query, { tiebreaker: log.id })).limit(limit).offset(offset),
    db.select({ total: count() }).from(log).where(where),
  ])
  const actors = await auditActorRefs(rows.map(row => row.actorId))
  return paginate({
    total: Number(totals?.total ?? 0),
    query,
    items: rows.map(row => toAuditEntryDto(row, row.actorId ? actors.get(row.actorId) ?? null : null)),
  })
})
