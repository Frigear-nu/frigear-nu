import { db, schema } from '@nuxthub/db'
import { asc, desc } from 'drizzle-orm'
import { donationsAccess } from '#shared/donations-access'

export default defineEventHandler(async (event) => {
  await authorize(event, donationsAccess.permissions.manage)
  setResponseHeader(event, 'Cache-Control', 'private, no-store')
  return db.select({
    id: schema.operations.id,
    name: schema.operations.name,
  }).from(schema.operations).orderBy(desc(schema.operations.startsAt), asc(schema.operations.id))
})
