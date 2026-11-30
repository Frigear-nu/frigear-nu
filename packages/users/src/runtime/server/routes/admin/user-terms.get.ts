import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { intIdParams, notFound } from '@frigear-nu/module-kit/server'
import { usersAccess } from '../../../access'
import type { UserTermsAcceptanceDto } from '../../../../types'

// `GET /api/admin/users/:id/terms` (`users:pii`, with `users.terms`): every terms acceptance of the user, newest first.
// A small bounded list, so an array. The IP hash and User-Agent are personal data, hence `:pii`.
export default defineEventHandler(async (event): Promise<UserTermsAcceptanceDto[]> => {
  await authorize(event, usersAccess.permissions.pii)
  const { id } = await getValidatedRouterParams(event, intIdParams().parse)
  const [target] = await db.select().from(schema.users).where(eq(schema.users.id, id)).limit(1)
  if (!target) throw notFound('User not found.')
  await authorize(event, usersAccess.permissions.pii, target)
  return usersTermsHistory(id)
})
