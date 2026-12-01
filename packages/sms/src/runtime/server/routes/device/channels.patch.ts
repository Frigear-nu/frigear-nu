import { smsAccess } from '../../../access'
import { channelsSchema } from '../../schemas'

// Changes what the phone offers, with an unlock code an admin made for it (a QR, or the admin signed in on the phone).
export default defineEventHandler(async (event) => {
  const device = await authorizeDevice(event, smsAccess.permissions.device)
  const body = await readValidatedBody(event, channelsSchema.parse)
  return smsChangeDeviceChannels(device.deviceId, body.unlockCode, body.channels)
})
