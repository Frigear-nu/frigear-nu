import { kv } from '@nuxthub/kv'
import { escapeSubscriptionEmailHtml } from './subscription-email'

const receiptKey = (id: string) => `subscriptions:welcome:${id}`

/** Keep the pending receipt before persisting the activation so a failed webhook can retry the email. */
export async function queueMembershipWelcome(id: string) {
  const key = receiptKey(id)
  if (!await kv.has(key)) await kv.set(key, 'pending')
}

export async function sendQueuedMembershipWelcome(id: string, userId: number) {
  const key = receiptKey(id)
  if (await kv.get(key) !== 'pending') return
  await sendMembershipWelcome(userId)
  await kv.set(key, 'sent')
}

export async function sendMembershipWelcome(userId: number) {
  const member = (await loadUserRefs([userId])).get(userId)
  if (!member?.email) return
  const config = useRuntimeConfig().public as { i18n?: { defaultLocale?: string } }
  const language = member.locale ?? config.i18n?.defaultLocale ?? 'en'
  const locale = language.toLowerCase().split(/[-_]/)[0] === 'da' ? 'da' : 'en'
  const name = member.name?.trim()
  const subject = locale === 'da' ? 'Velkommen som medlem!' : 'Welcome to your membership!'
  const greeting = locale === 'da'
    ? (name ? `Hej ${name},` : 'Hej,')
    : (name ? `Hi ${name},` : 'Hi,')
  const message = locale === 'da'
    ? 'Dit medlemskab er nu aktivt. Tak, fordi du er med!'
    : 'Your membership is now active. Thank you for joining!'
  await dispatchEmailNotification({
    to: member.email,
    subject,
    text: `${greeting}\n\n${message}`,
    body: `<p>${escapeSubscriptionEmailHtml(greeting)}</p><p>${escapeSubscriptionEmailHtml(message)}</p>`,
    template: { name: 'subscriptions-welcome', locale, props: { name, subject, greeting, message } },
  })
}
