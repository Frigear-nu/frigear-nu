import { eq } from 'drizzle-orm'
import { smsPush } from '#sms/push'
import { notConfigured } from '@frigear-nu/module-kit/server'
import { smsAccess } from '../../../access'
import { SMS_PUSH_OWNER_TYPE } from '../../../utils'
import { devicePushSchema } from '../../schemas'

// Registers the phone for push notifications (`@frigear-nu/push`, owner `sms-device`): wake-ups for its queue, and
// pushes for its operation when it offers push.
export default defineEventHandler(async (event) => {
  const device = await authorizeDevice(event, smsAccess.permissions.device)
  const body = await readValidatedBody(event, devicePushSchema.parse)
  if (!smsPush) throw notConfigured('Push notifications are not installed on this server.')
  const registered = await smsPush.registerPushDeviceForOwner(event, { type: SMS_PUSH_OWNER_TYPE, id: device.deviceId }, body)
  const { db, schema } = useSmsDb()
  await db.update(schema.smsDevices).set({ pushDeviceId: registered.id, updatedAt: new Date() }).where(eq(schema.smsDevices.id, device.deviceId))
  return registered
})
