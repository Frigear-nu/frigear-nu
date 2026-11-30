import type { UserTermsStatusDto } from '../../../../types'

// `GET /api/users/me/terms` (session only, with `users.terms`): the current terms, the caller's latest acceptance and
// whether it is of the current version.
export default defineEventHandler(async (event): Promise<UserTermsStatusDto> => {
  const user = await requireUser(event, { sessionOnly: true })
  return usersTermsStatus(event, Number(user.id))
})
