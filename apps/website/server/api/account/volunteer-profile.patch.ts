import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { notFound } from '@frigear-nu/module-kit/server'
import { peopleNumberField } from '#shared/volunteer-profile'

const bodySchema = z.object({
  // The caller's id in the volunteer system; `null` or an empty string clears it, leaving it out keeps it.
  peopleNumber: peopleNumberField().optional(),
  // The caller's own media choices: no photos of them as the main subject, no tagging online.
  photoOptOut: z.boolean().optional(),
  tagOptOut: z.boolean().optional(),
})

// `PATCH /api/account/volunteer-profile` (`profile:write`, implicit): the signed-in user's own people number and photo
// and tagging choices, also through a token given that scope. Answers the profile DTO, like `PATCH /api/users/me`.
export default defineEventHandler(async (event) => {
  const { user, kind } = await authorize(event, 'profile:write')
  const { peopleNumber, photoOptOut, tagOptOut } = await readValidatedBody(event, bodySchema.parse)

  const [updated] = await db.update(schema.users)
    .set({
      ...(peopleNumber !== undefined ? { peopleNumber } : {}),
      ...(photoOptOut !== undefined ? { photoOptOut } : {}),
      ...(tagOptOut !== undefined ? { tagOptOut } : {}),
      updatedAt: new Date(),
    })
    .where(eq(schema.users.id, user.id))
    .returning()
  if (!updated) throw notFound('User not found.')

  // The account page reads these from the session, like the rest of the profile.
  if (kind === 'session') await setUserSession(event, { user: mapUserToSession(updated) })
  return toProfileDtoExtended(event, updated)
})
