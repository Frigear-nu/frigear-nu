import type { H3Event } from 'h3'
import { created } from '@frigear-nu/module-kit/server'
import { smsAccess } from '../../../access'
import { broadcastSchema } from '../../schemas'
import { smsDeliverPending } from '../../utils/sms-send'
import { smsRuntimeConfig } from '../../utils/sms-providers'

// Sends one text to the members of some grants and typed numbers: queued now, and sent in batches right after the
// answer (for up to 20 seconds) and then by `sms:deliver`. The first batches never wait for the cron, which a
// Cloudflare preview deployment does not run.
export default defineEventHandler(async (event) => {
  const { user } = await authorize(event, smsAccess.permissions.broadcast)
  const body = await readValidatedBody(event, broadcastSchema.parse)
  const broadcast = await smsCreateBroadcast(event, body, Number(user.id))
  const work = deliverNow(event).catch(error => console.warn('[@frigear-nu/sms] could not start sending the broadcast', error))
  if (typeof event.waitUntil === 'function') event.waitUntil(work)
  else await work
  return created(event, broadcast)
})

async function deliverNow(event: H3Event) {
  const limit = smsRuntimeConfig().batchSize
  const until = Date.now() + 20_000
  while (Date.now() < until) {
    const counts = await smsDeliverPending({ limit, event })
    // A short batch: nothing is left, or every phone is at its limit (the rest stays queued for `sms:deliver`).
    if (counts.processed < limit) return
  }
}
