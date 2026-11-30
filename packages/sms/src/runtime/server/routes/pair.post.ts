import { smsAccess } from '../../access'
import { pairSchema } from '../schemas'

// Pairs a phone and answers its token once. With `code` (the QR an admin showed) anyone holding the code may pair;
// without one the caller must be an admin with `sms:pair` (a session, or the phone app's OAuth token with the
// `sms-pair` scope), which adds a new phone. The app signs that admin out again right after.
export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, pairSchema.parse)
  if (body.code) return smsPairDevice(body, null)
  const { user } = await authorize(event, smsAccess.permissions.pair)
  return smsPairDevice(body, { userId: Number(user.id) })
})
