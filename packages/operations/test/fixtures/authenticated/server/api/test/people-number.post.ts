import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { z } from 'zod'

// Test only: sets the caller's host-like `peopleNumber` (`server/db/extend.sqlite.ts`), as a host route would.
export default defineEventHandler(async (event) => {
  const principal = await requireAuth(event)
  const { peopleNumber } = await readValidatedBody(event, z.object({ peopleNumber: z.string().nullable() }).parse)
  await db.update(schema.users).set({ peopleNumber } as Partial<typeof schema.users.$inferInsert>).where(eq(schema.users.id, Number(principal.user.id)))
  return { ok: true }
})
