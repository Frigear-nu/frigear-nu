import type { H3Event } from 'h3'
import { and, eq, isNotNull, isNull, lt, or } from 'drizzle-orm'
import { smsPush } from '#sms/push'
import type { Translated } from '@frigear-nu/notify/types'
import type { SmsDeviceChannels } from '../../../types'
import { SMS_PUSH_OWNER_TYPE } from '../../utils'
import { smsHasDatabase, useSmsDb } from './sms-db'

// Pushes to paired phones go through `@frigear-nu/push` (owner type `sms-device`) when it is installed; `#sms/push` is
// `null` without it, and these do nothing.

/** Whether push is installed, so phones can be woken and reached. */
export const smsPushAvailable = (): boolean => !!smsPush

const lastWake = new Map<string, number>()
const WAKE_EVERY_MS = 30_000

/**
 * Wakes a phone that has messages waiting (at most once per 30 seconds per phone), so it claims them without polling
 * often. Errors are logged: the phone still claims on its next heartbeat.
 */
export async function smsWakeDevice(event: H3Event | undefined, deviceId: string): Promise<void> {
  await smsWakeByEmail(deviceId)
  if (!smsPush) return
  const now = Date.now()
  if ((lastWake.get(deviceId) ?? 0) > now - WAKE_EVERY_MS) return
  lastWake.set(deviceId, now)
  try {
    await smsPush.sendPushToOwners(event, {
      owners: [{ type: SMS_PUSH_OWNER_TYPE, id: deviceId }],
      title: { da: 'SMS venter', en: 'Messages waiting' },
      body: { da: 'Der er SMS, som skal sendes.', en: 'There are text messages to send.' },
      data: { type: 'sms.outbox' },
    })
  }
  catch (error) {
    console.warn(`[@frigear-nu/sms] could not wake phone ${deviceId}`, error)
  }
}

/**
 * Sends a push notification to paired phones that offer push (`channels.push`): those of `operationId`, or the ones
 * in `deviceIds`, or every one. For the shared phone of a location ("the BA phone"), next to the people's own phones.
 * Answers how many phones it went to; 0 without push or the database.
 */
export async function smsPushToDevices(event: H3Event | undefined, message: { operationId?: string | null, deviceIds?: string[], title: Translated, body: Translated, url?: string, data?: Record<string, string> }): Promise<number> {
  if (!smsPush || !smsHasDatabase()) return 0
  const { db, schema } = useSmsDb()
  const conditions = [isNull(schema.smsDevices.revokedAt)]
  if (message.operationId) conditions.push(eq(schema.smsDevices.operationId, message.operationId))
  const rows = await db.select({ id: schema.smsDevices.id, channels: schema.smsDevices.channels }).from(schema.smsDevices).where(and(...conditions))
  const targets = rows.filter(row => (row.channels as SmsDeviceChannels | null)?.push && (!message.deviceIds || message.deviceIds.includes(row.id)))
  if (!targets.length) return 0
  await smsPush.sendPushToOwners(event, {
    owners: targets.map(row => ({ type: SMS_PUSH_OWNER_TYPE, id: row.id })),
    title: message.title,
    body: message.body,
    ...(message.url ? { url: message.url } : {}),
    ...(message.data ? { data: message.data } : {}),
  })
  return targets.length
}

/**
 * The subject of the wake-up email. Fixed and recognisable: an iPhone's Shortcuts automation ("When I get an email"
 * from the server's sender, subject contains this) runs the send shortcut, which claims and sends what waits.
 */
export const SMS_WAKE_EMAIL_SUBJECT = 'Sysgear: messages waiting'

/** At most one wake-up email per phone this often, while messages wait. */
export const SMS_WAKE_EMAIL_EVERY_MS = 60_000

/**
 * Emails an iPhone that has a wake-up address (a push cannot start a shortcut, an email can), at most once a minute per
 * phone. The throttle is a conditional update of `wakeEmailedAt`, so two workers never both send. Answers whether an
 * email went out; errors are logged (the sweep tries again while messages wait).
 */
export async function smsWakeByEmail(deviceId: string, now = new Date()): Promise<boolean> {
  if (!smsHasDatabase()) return false
  const { db, schema } = useSmsDb()
  const devices = schema.smsDevices
  const [due] = await db.update(devices).set({ wakeEmailedAt: now })
    .where(and(
      eq(devices.id, deviceId),
      eq(devices.platform, 'ios'),
      isNotNull(devices.wakeEmail),
      isNull(devices.revokedAt),
      or(isNull(devices.wakeEmailedAt), lt(devices.wakeEmailedAt, new Date(now.getTime() - SMS_WAKE_EMAIL_EVERY_MS))),
    ))
    .returning({ wakeEmail: devices.wakeEmail, name: devices.name })
  if (!due?.wakeEmail) return false
  try {
    await dispatchEmailNotification({
      to: due.wakeEmail,
      subject: SMS_WAKE_EMAIL_SUBJECT,
      body: `<p>Text messages are waiting for ${escapeHtml(due.name)}. This email starts the phone's send shortcut.</p>`,
      text: `Text messages are waiting for ${due.name}. This email starts the phone's send shortcut.`,
      meta: { source: 'sms', topic: 'sms.wake' },
    })
    return true
  }
  catch (error) {
    console.warn(`[@frigear-nu/sms] could not email phone ${deviceId} to wake it`, error)
    return false
  }
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`)
