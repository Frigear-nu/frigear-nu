import { db, schema } from '@nuxthub/db'
import { desc } from 'drizzle-orm'
import { setResponseHeaders } from 'h3'
import { toCsv } from '@frigear-nu/module-kit/server'
import { auditAccess } from '../../../access'
import { AUDIT_EXPORT_MAX_ROWS, AUDIT_MODULE } from '../../../utils/kinds'

const BATCH = 1000

const HEADER = ['Time', 'Action', 'Kind', 'Module', 'Actor ID', 'Actor', 'Credential', 'Target type', 'Target ID', 'Data']

// Every entry the list's filters and search match (newest first, at most `AUDIT_EXPORT_MAX_ROWS`), as a CSV download.
// `audit-export:pii`. The export is an entry of its own (`audit.exported`), recorded after the rows were read, with
// the filters it applied but not the search term.
export default defineEventHandler(async (event) => {
  await authorize(event, auditAccess.permissions['audit-export:pii'])
  const query = await getValidatedQuery(event, auditExportQuery.parse)
  const log = schema.auditLog
  const where = auditWhere(query)

  const rows: string[][] = []
  for (let offset = 0; offset < AUDIT_EXPORT_MAX_ROWS; offset += BATCH) {
    const batch = await db.select().from(log).where(where).orderBy(desc(log.createdAt), desc(log.id))
      .limit(Math.min(BATCH, AUDIT_EXPORT_MAX_ROWS - offset)).offset(offset)
    const actors = await auditActorRefs(batch.map(row => row.actorId))
    for (const row of batch) {
      const entry = toAuditEntryDto(row, row.actorId ? actors.get(row.actorId) ?? null : null)
      rows.push([
        entry.createdAt,
        entry.action,
        entry.kind,
        entry.module,
        entry.actorId ?? '',
        entry.actor?.name ?? '',
        entry.credential,
        entry.targetType ?? '',
        entry.targetId ?? '',
        entry.data ? JSON.stringify(entry.data) : '',
      ])
    }
    if (batch.length < BATCH) break
  }

  await recordDownload(event, {
    action: 'audit.exported',
    module: AUDIT_MODULE,
    format: 'csv',
    rowCount: rows.length,
    filters: auditExportFilters(query),
  })

  setResponseHeaders(event, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': 'attachment; filename="audit-log.csv"',
    'cache-control': 'no-store',
  })
  return toCsv([HEADER, ...rows])
})
