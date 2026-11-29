import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { z } from 'zod'

// Test-only: deletes a user the way `DELETE /api/admin/users/:id` of `@frigear-nu/users` does (the users admin API is
// off in this fixture): the row goes, then `users:deleted` fires.
export default defineEventHandler(async (event) => {
  const { userId } = await readValidatedBody(event, z.object({ userId: z.number().int() }).parse)
  await db.delete(schema.users).where(eq(schema.users.id, userId))
  await useNitroApp().hooks.callHook('users:deleted', { event, userId })
  return { ok: true }
})
