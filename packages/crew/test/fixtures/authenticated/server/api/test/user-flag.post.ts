import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { z } from 'zod'

// Test only: writes the host-like `users.flagged` column of `server/db/extend.sqlite.ts`, as a host route would.
const bodySchema = z.object({ id: z.number(), flagged: z.boolean() })

export default defineEventHandler(async (event) => {
  const { id, flagged } = await readValidatedBody(event, bodySchema.parse)
  await db.update(schema.users).set({ flagged } as Partial<typeof schema.users.$inferInsert>).where(eq(schema.users.id, id))
  return { id }
})
