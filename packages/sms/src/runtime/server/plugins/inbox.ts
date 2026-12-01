import { eq } from 'drizzle-orm'
import type { SmsDeviceChannels, SmsReceivedContext } from '../../../types'
import { smsHasDatabase, useSmsDb } from '../utils/sms-db'

// Texts become inbox threads (`@frigear-nu/inbox`, channel `sms`): the account whose address is the number the text was
// sent to takes it. A phone that does not offer inbox SMS (`channels.inboxSms`) is left out. Senders are not verified
// (`authenticated: false`, no account link), but the caller ID threads them: a text joins its sender's open thread on
// the same receive number (`callerId`).
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('sms:received', async (ctx: SmsReceivedContext) => {
    if (!ctx.event || !smsHasDatabase()) return
    if (ctx.deviceId) {
      const { db, schema } = useSmsDb()
      const [device] = await db.select({ channels: schema.smsDevices.channels }).from(schema.smsDevices).where(eq(schema.smsDevices.id, ctx.deviceId)).limit(1)
      if ((device?.channels as SmsDeviceChannels | undefined)?.inboxSms === false) return
    }
    try {
      await inboxReceive(ctx.event, 'sms', {
        address: ctx.to,
        contact: { externalId: ctx.from, phone: ctx.from.startsWith('+') ? ctx.from : null },
        externalId: ctx.id,
        body: ctx.body,
        // Not verified (numbers can be spoofed), but the number is the sender's identity on SMS: texts from it to
        // the same receive number go into its open thread.
        authenticated: false,
        callerId: true,
      })
    }
    catch (error) {
      console.error('[@frigear-nu/sms] the inbox could not store a text', error)
    }
  })
})
