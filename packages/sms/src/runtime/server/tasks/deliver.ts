import { smsDeliverPending } from '../utils/sms-send'
import { smsRuntimeConfig } from '../utils/sms-providers'

// Sends a batch of deferred messages (broadcasts, `sendSms({ defer: true })`). `payload.batchSize` overrides the
// configured batch, for tests.
export default defineTask({
  meta: {
    name: 'sms:deliver',
    description: 'Send a batch of queued SMS (broadcasts and deferred messages).',
  },
  async run({ payload }) {
    const limit = typeof payload?.batchSize === 'number' && Number.isSafeInteger(payload.batchSize) && payload.batchSize > 0 ? payload.batchSize : smsRuntimeConfig().batchSize
    return { result: await smsDeliverPending({ limit }) }
  },
})
