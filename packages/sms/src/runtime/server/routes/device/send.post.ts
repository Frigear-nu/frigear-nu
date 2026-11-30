import { apiError } from '@frigear-nu/module-kit/server'
import { eq } from 'drizzle-orm'
import { smsAccess } from '../../../access'
import { smsNumberMatches } from '../../../utils/routing'
import { deviceSendSchema } from '../../schemas'

// A text composed on the phone: logged and queued for the phone itself (one of its lines), then claimed like any other.
export default defineEventHandler(async (event) => {
  const device = await authorizeDevice(event, smsAccess.permissions.device)
  const body = await readValidatedBody(event, deviceSendSchema.parse)
  const { db, schema } = useSmsDb()
  const lines = (await db.select().from(schema.smsNumbers).where(eq(schema.smsNumbers.deviceId, device.deviceId)))
    .filter(line => line.enabled && line.canSend)
    .sort((a, b) => a.priority - b.priority)
  const line = body.from ? lines.find(item => smsNumberMatches(item, body.from!)) : lines[0]
  if (!line) throw apiError(400, 'no_number', 'This phone has no enabled line to send from.')
  return sendSms({ to: body.to, body: body.body, from: line.id, failover: false, source: 'device', ref: device.deviceId, event })
})
