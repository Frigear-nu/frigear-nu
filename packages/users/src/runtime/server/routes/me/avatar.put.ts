import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { notFound } from '@frigear-nu/module-kit/server'
import { usersAccess } from '../../../access'

// Uploads the caller's avatar (multipart `file`: a PNG, JPEG or WebP, 415 otherwise; at most `users.maxAvatarBytes`, 413
// above). The account page sends it cropped to a square. The previous uploaded image is deleted once the row points at
// the new one; when the write fails, the new image is deleted instead. Answers the profile DTO.
export default defineEventHandler(async (event) => {
  // `profile:write` (implicit): also through a token given that scope.
  const { user, kind } = await authorize(event, usersAccess.permissions['profile:write'])
  const avatar = await storeUserAvatar(event, user.id)

  const [current] = await db.select({ avatar: schema.users.avatar }).from(schema.users).where(eq(schema.users.id, user.id))
  const [updated] = await db.update(schema.users)
    .set({ avatar, updatedAt: new Date() })
    .where(eq(schema.users.id, user.id))
    .returning()
    .catch(async (error: unknown) => {
      await deleteUserAvatar(avatar, user.id)
      throw error
    })
  if (!updated) {
    await deleteUserAvatar(avatar, user.id)
    throw notFound('User not found.')
  }
  if (current?.avatar !== avatar) await deleteUserAvatar(current?.avatar, user.id)

  if (kind === 'session') await setUserSession(event, { user: mapUserToSession(updated) })
  return toProfileDtoExtended(event, updated)
})
