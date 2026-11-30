import { z } from 'zod'
import { notFound } from '@frigear-nu/module-kit/server'
import { USERS_AVATAR_FILE_PATTERN } from '../../utils/avatar'

const paramsSchema = z.object({
  userId: z.string().regex(/^\d{1,15}$/).transform(Number),
  file: z.string().regex(USERS_AVATAR_FILE_PATTERN),
})

// An uploaded avatar, public like the avatars of sign-in providers: everyone who sees a user's name may see their
// photo. Only an avatar's own file name is looked up; anything else is a 404.
export default defineEventHandler(async (event) => {
  const params = await getValidatedRouterParams(event, value => paramsSchema.safeParse(value))
  if (!params.success) throw notFound('There is no image.')
  return serveUserAvatar(event, params.data.userId, params.data.file)
})
