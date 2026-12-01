import { z } from 'zod'
import { apiError } from '@frigear-nu/module-kit/server'
import type { UserTermsStatusDto } from '../../../../types'

const bodySchema = z.object({
  // The version the person was shown: accepting an older one (the terms changed in the meantime) is refused.
  version: z.string().trim().min(1).max(100),
  // The language of the text they read; one without a terms file counts as the first file's.
  locale: z.string().trim().max(35).optional(),
})

// `POST /api/users/me/terms` (session only, with `users.terms`): the caller accepts the current terms (the prompt a
// signed-in user gets for new terms). The server sets the time, the hash of the text, the IP hash and the User-Agent.
// Answers the status, like `GET`. 409 `outdated_version` when `version` is not the current one.
export default defineEventHandler(async (event): Promise<UserTermsStatusDto> => {
  const user = await requireUser(event, { sessionOnly: true })
  const body = await readValidatedBody(event, bodySchema.parse)
  const config = usersTermsConfig(event)!

  if (body.version !== config.version) {
    throw apiError(409, 'outdated_version', 'These terms are not the current ones: reload the page.', { version: config.version })
  }

  await usersRecordTermsAcceptance(event, Number(user.id), { locale: body.locale, source: 'prompt' })
  return usersTermsStatus(event, Number(user.id))
})
