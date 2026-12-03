import { kv } from '@nuxthub/kv'
import { dispatchMembershipEmail, membershipEmailRecipient } from './subscription-email'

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
  const recipient = await membershipEmailRecipient(userId)
  if (!recipient) return
  const danish = recipient.locale === 'da'
  await dispatchMembershipEmail(recipient, 'subscriptions-welcome', {
    subject: danish ? 'Velkommen som medlem!' : 'Welcome to your membership!',
    message: danish ? 'Dit medlemskab er nu aktivt. Tak, fordi du er med!' : 'Your membership is now active. Thank you for joining!',
  })
}
