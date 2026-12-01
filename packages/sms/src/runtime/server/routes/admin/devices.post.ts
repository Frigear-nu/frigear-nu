import { created } from '@frigear-nu/module-kit/server'
import { smsAccess } from '../../../access'
import { deviceCreateSchema } from '../../schemas'

// Adds a phone; pair it next with a code (`POST /api/admin/sms/devices/:id/pairing`).
export default defineEventHandler(async (event) => {
  const { user } = await authorize(event, smsAccess.permissions['system-admin:write'])
  const body = await readValidatedBody(event, deviceCreateSchema.parse)
  const row = await smsCreateDevice(body, Number(user.id))
  return created(event, toSmsDeviceDto(row))
})
