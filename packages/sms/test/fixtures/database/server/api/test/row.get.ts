import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'

// Test-only: a raw row of an SMS table (`?table=smsOutbox&id=...`), to check what is stored (sealed secrets).
export default defineEventHandler(async (event) => {
  const { table, id } = getQuery(event) as { table: 'smsOutbox' | 'smsProviders' | 'smsDevices' | 'smsInbound', id: string }
  const target = schema[table]
  const [row] = await db.select().from(target).where(eq(target.id, id)).limit(1)
  return row ?? null
})
