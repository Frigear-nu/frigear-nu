import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { peopleNumberField } from '#shared/volunteer-profile'

const bodySchema = z.object({
  // `null` or an empty string clears it. The opt-outs are not here: they are the user's own choice.
  peopleNumber: peopleNumberField(),
})

// `PATCH /api/admin/users/:id/volunteer-profile` (`users:update`, with target protection, `loadUsersAdminTarget`): the
// user's people number. Not personal data like the phone number, so no `users:pii`. Answers the staff user DTO.
export default defineEventHandler(async (event) => {
  const { target } = await loadUsersAdminTarget(event, 'update')
  const { peopleNumber } = await readValidatedBody(event, bodySchema.parse)
  const pii = await allows(event, 'users:pii', target)
  if (peopleNumber === (target.peopleNumber ?? null)) return toAdminUserDtoExtended(event, target, { pii })

  const [updated] = await db.update(schema.users)
    .set({ peopleNumber, updatedAt: new Date() })
    .where(eq(schema.users.id, target.id))
    .returning()
  return toAdminUserDtoExtended(event, updated ?? target, { pii })
})
