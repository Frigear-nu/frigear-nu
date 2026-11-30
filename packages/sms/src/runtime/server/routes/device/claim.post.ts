import { smsAccess } from '../../../access'
import { claimSchema } from '../../schemas'

// Claims the messages waiting for this phone's lines, oldest first. Report each with `.../outbox/:id/result`.
export default defineEventHandler(async (event) => {
  const device = await authorizeDevice(event, smsAccess.permissions.device)
  const { limit } = await readValidatedBody(event, claimSchema.parse)
  return smsDeviceClaim(device.deviceId, limit)
})
