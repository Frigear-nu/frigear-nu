import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'

// Test-only: `notifyUser` as another module calls it (SMS only).
export default defineEventHandler(async (event) => {
  const { email, topic, body, meta } = await readBody<{ email: string, topic: string, body: string, meta?: Record<string, unknown> }>(event)
  const [user] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)).limit(1)
  return notifyUser(user!.id, { topic, sms: { body, ...(meta ? { meta } : {}) } })
})
