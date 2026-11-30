import { eq, and } from 'drizzle-orm'
import { smsAccess } from '../../../access'
import { deviceInboundSchema } from '../../schemas'

// A text the phone received, on one of its lines (by number, or by SIM subscription id). Stored once per `externalId`.
export default defineEventHandler(async (event) => {
  const device = await authorizeDevice(event, smsAccess.permissions.device)
  const body = await readValidatedBody(event, deviceInboundSchema.parse)
  const { db, schema } = useSmsDb()
  const lines = await db.select().from(schema.smsNumbers).where(and(eq(schema.smsNumbers.deviceId, device.deviceId)))
  const line = body.subscriptionId !== undefined
    ? lines.find(item => item.simSubscriptionId === body.subscriptionId)
    : lines.find(item => item.number && item.number === body.to)
  const result = await smsReceive(event, {
    providerId: 'device',
    externalId: `${device.deviceId}:${body.externalId}`,
    from: body.from,
    to: line?.number ?? body.to ?? '',
    body: body.body,
    receivedAt: body.receivedAt,
    deviceId: device.deviceId,
    numberId: line?.id ?? null,
  })
  return result
})
