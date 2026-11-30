import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { noContent, notFound } from '@frigear-nu/module-kit/server'
import { usersAccess } from '../../../access'

// Removes the caller's avatar, uploaded or from a sign-in provider; an uploaded image is deleted. 204.
export default defineEventHandler(async (event) => {
  const { user, kind } = await authorize(event, usersAccess.permissions['profile:write'])

  const [current] = await db.select({ avatar: schema.users.avatar }).from(schema.users).where(eq(schema.users.id, user.id))
  if (!current) throw notFound('User not found.')
  const [updated] = await db.update(schema.users)
    .set({ avatar: null, updatedAt: new Date() })
    .where(eq(schema.users.id, user.id))
    .returning()
  await deleteUserAvatar(current.avatar, user.id)

  if (kind === 'session' && updated) await setUserSession(event, { user: mapUserToSession(updated) })
  return noContent(event)
})
