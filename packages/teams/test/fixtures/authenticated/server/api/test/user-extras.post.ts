import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { z } from 'zod'

// Test-only: sets a user's avatar and the host-like `hideAvatar` column of `server/db/extend.sqlite.ts`, as a host route would.
const bodySchema = z.object({ id: z.number(), avatar: z.string().nullable().optional(), hideAvatar: z.boolean().optional() })

export default defineEventHandler(async (event) => {
  const { id, ...values } = await readValidatedBody(event, bodySchema.parse)
  await db.update(schema.users).set(values as Partial<typeof schema.users.$inferInsert>).where(eq(schema.users.id, id))
  return { id }
})
