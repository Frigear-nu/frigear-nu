import type { SMSNotification } from '@frigear-nu/notify/types'
import { sendSms } from './utils/sms-send'

const text = (value: unknown): string | undefined => typeof value === 'string' && value ? value : undefined

/**
 * The SMS driver of `@frigear-nu/notify` (`notify.sms.driver`), which this module sets as notify's default: a
 * `dispatchSMSNotification` (and the SMS channel of `notifyUser`) goes out through `sendSms`. `meta.source` (the
 * sending module; `notifyUser` sets the topic's, a direct dispatch should set its own, else `notify`), `meta.topic`,
 * `meta.from`, `meta.operationId` and `meta.ref` are passed on. A recipient whose number is not in
 * international format is logged and skipped; a message nothing could send is logged by `sendSms` (`sms:failed`).
 */
export default async function smsNotifyDriver(notification: SMSNotification): Promise<void> {
  const meta = (notification.meta ?? {}) as Record<string, unknown>
  const recipients = Array.isArray(notification.to) ? notification.to : [notification.to]
  for (const to of recipients) {
    try {
      await sendSms({
        to,
        body: notification.body,
        from: text(meta.from) ?? null,
        operationId: text(meta.operationId) ?? null,
        source: text(meta.source) ?? 'notify',
        topic: text(meta.topic) ?? null,
        ref: text(meta.ref) ?? null,
      })
    }
    catch (error) {
      console.error('[@frigear-nu/sms] notify could not send an SMS', error)
      throw error
    }
  }
}
