import { created } from '@frigear-nu/module-kit/server'
import { smsAccess } from '../../access'
import { unlockSchema } from '../schemas'

// An unlock code for a phone's settings, for an admin signed in on the phone (`sms:pair`). Short-lived; the phone
// sends it with `PATCH /api/sms/device/channels` and keeps neither the code nor the admin's sign-in.
export default defineEventHandler(async (event) => {
  const { user } = await authorize(event, smsAccess.permissions.pair)
  const { deviceId } = await readValidatedBody(event, unlockSchema.parse)
  return created(event, await smsUnlockCode(event, deviceId, Number(user.id)))
})
