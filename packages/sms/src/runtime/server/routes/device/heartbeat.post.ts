import { smsAccess } from '../../../access'
import { heartbeatSchema } from '../../schemas'

// The phone is alive: online, its SIM lines, and how many messages wait for it.
export default defineEventHandler(async (event) => {
  const device = await authorizeDevice(event, smsAccess.permissions.device)
  const body = await readValidatedBody(event, heartbeatSchema.parse)
  return smsDeviceHeartbeat(device.deviceId, body)
})
