import type { InboxChannelAdapter, InboxSendContext } from '@frigear-nu/inbox/utils'
import { sendSms } from '../utils/sms-send'

// The `sms` channel of `@frigear-nu/inbox` (registered with `extendInbox`): one channel account per receive number
// (`address` = the number). Texts come in through `sms:received` (`plugins/inbox.ts`); a reply goes out with `sendSms`
// from the number the thread came in on, so the person gets the answer from the number they wrote to.
const smsInboxChannel: InboxChannelAdapter = {
  id: 'sms',
  async send(ctx: InboxSendContext) {
    const to = ctx.contact.phone || ctx.contact.externalId
    const result = await sendSms({
      to,
      body: ctx.message.body,
      from: ctx.account?.address ?? null,
      failover: !ctx.account?.address,
      source: 'inbox',
      ref: ctx.thread.id,
      event: ctx.event,
    })
    if (result.status === 'failed') throw new Error(`The SMS could not be sent (${result.error ?? 'no_route'}).`)
    return { externalId: result.id }
  },
}

export default smsInboxChannel
