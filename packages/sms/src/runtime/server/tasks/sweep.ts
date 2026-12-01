import { smsSweep } from '../utils/sms-sweep'

// Claim timeouts (failover), stale claims, offline phones and retention (see `smsSweep`). `payload.now` (an ISO date)
// runs it as of another moment, for tests.
export default defineTask({
  meta: {
    name: 'sms:sweep',
    description: 'Fail over unclaimed phone messages, mark silent phones offline and prune old messages.',
  },
  async run({ payload }) {
    const now = typeof payload?.now === 'string' && !Number.isNaN(Date.parse(payload.now)) ? new Date(payload.now) : undefined
    return { result: await smsSweep({ now }) }
  },
})
