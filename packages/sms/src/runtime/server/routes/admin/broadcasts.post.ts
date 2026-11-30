import { created } from '@frigear-nu/module-kit/server'
import { smsAccess } from '../../../access'
import { broadcastSchema } from '../../schemas'

// Sends one text to the members of some grants and typed numbers: queued now, sent in batches by `sms:deliver`.
export default defineEventHandler(async (event) => {
  const { user } = await authorize(event, smsAccess.permissions.broadcast)
  const body = await readValidatedBody(event, broadcastSchema.parse)
  return created(event, await smsCreateBroadcast(event, body, Number(user.id)))
})
