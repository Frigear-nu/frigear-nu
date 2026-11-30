import { z } from 'zod'

// Test only: moves the caller's session sign-in time (`signedInAt`) that many seconds into the past, as if they had
// signed in back then. The response carries the resealed cookie.
const bodySchema = z.object({ seconds: z.number().int().min(0) })

export default defineEventHandler(async (event) => {
  const { seconds } = await readValidatedBody(event, bodySchema.parse)
  const session = await getUserSession(event)
  if (!session.user) throw createError({ statusCode: 401 })
  const signedInAt = Date.now() - seconds * 1000
  await setUserSession(event, { signedInAt })
  return { signedInAt }
})
