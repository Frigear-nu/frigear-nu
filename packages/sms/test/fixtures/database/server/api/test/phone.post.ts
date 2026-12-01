import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'

// Test-only: sets a user's phone (`users.phone`) and answers their id.
export default defineEventHandler(async (event) => {
  const { email, phone } = await readBody<{ email: string, phone: string | null }>(event)
  const [user] = await db.update(schema.users).set({ phone }).where(eq(schema.users.email, email)).returning()
  return { id: user?.id }
})
