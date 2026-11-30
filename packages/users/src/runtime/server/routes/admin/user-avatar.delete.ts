import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { noContent } from '@frigear-nu/module-kit/server'

// Staff remove a user's avatar (an inappropriate photo): `users:update` (outright, then on the user, with target
// protection). An uploaded image is deleted; an avatar from a sign-in provider is cleared too. 204.
export default defineEventHandler(async (event) => {
  const { target } = await loadUsersAdminTarget(event, 'update')
  if (target.avatar !== null) {
    await db.update(schema.users).set({ avatar: null, updatedAt: new Date() }).where(eq(schema.users.id, target.id))
    await deleteUserAvatar(target.avatar, target.id)
  }
  return noContent(event)
})
