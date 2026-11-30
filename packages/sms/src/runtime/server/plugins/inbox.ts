import { eq } from 'drizzle-orm'
import type { SmsDeviceChannels, SmsReceivedContext } from '../../../types'
import { smsHasDatabase, useSmsDb } from '../utils/sms-db'

// Texts become inbox threads (`@frigear-nu/inbox`, channel `sms`): the account whose address is the number the text was
// sent to takes it. A phone that does not offer inbox SMS (`channels.inboxSms`) is left out. Senders are not verified
// (`authenticated: false`): a number can be spoofed, so a text never joins another person's thread.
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
        authenticated: false,
      })
    }
    catch (error) {
      console.error('[@frigear-nu/sms] the inbox could not store a text', error)
    }
  })
})
