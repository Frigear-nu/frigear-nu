import { db, schema } from '@nuxthub/db'
import { asc } from 'drizzle-orm'
import { auditAccess } from '../../../access'

// The modules that recorded entries, by name: the options of the viewer's module filter. `audit:pii`.
export default defineEventHandler(async (event): Promise<string[]> => {
  await authorize(event, auditAccess.permissions.pii)
  const rows = await db.selectDistinct({ module: schema.auditLog.module }).from(schema.auditLog).orderBy(asc(schema.auditLog.module))
  return rows.map(row => row.module)
})
