import { idParams, noContent } from '@frigear-nu/module-kit/server'
import { smsAccess } from '../../../access'
import { resultSchema } from '../../schemas'

// What became of a claimed message: `sent`, `delivered`, or `failed` (routing moves on to the next number).
export default defineEventHandler(async (event) => {
  const device = await authorizeDevice(event, smsAccess.permissions.device)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const body = await readValidatedBody(event, resultSchema.parse)
  await smsDeviceResult(event, device.deviceId, id, body)
  return noContent(event)
})
