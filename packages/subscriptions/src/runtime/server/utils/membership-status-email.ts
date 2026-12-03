import { db, schema } from '@nuxthub/db'
import { kv } from '@nuxthub/kv'
import { and, eq } from 'drizzle-orm'
import { subscriptionsEntitledWhere } from './subscriptions'
import { dispatchMembershipEmail, membershipEmailLinks, membershipEmailRecipient, subscriptionEmailMessages } from './subscription-email'

export async function sendMembershipStatusEmail(
  userId: number,
  kind: 'payment-failed' | 'ended',
  reference: string,
  config: ReturnType<typeof useRuntimeConfig>,
  now: Date,
) {
  const key = `subscriptions:membership-${kind}:${reference}`
  if (await kv.has(key)) return

  if (kind === 'ended') {
    const table = schema.subscriptions
    const active = await db.select({ planKey: table.planKey }).from(table)
      .where(and(eq(table.userId, userId), subscriptionsEntitledWhere(now)))
    const plans = config.subscriptions.plans
    const restrictPlans = Object.keys(plans).length > 0
    if (active.some(row => !restrictPlans || (row.planKey && Object.hasOwn(plans, row.planKey)))) return
  }

  const { membership, portal } = membershipEmailLinks(config)
  const link = kind === 'payment-failed' ? portal ?? membership : membership
  if (kind === 'payment-failed' && !link) return
  const recipient = await membershipEmailRecipient(userId)
  if (!recipient) return
  const { subject, message, actionLabel } = subscriptionEmailMessages[recipient.locale][kind]
  await dispatchMembershipEmail(recipient, `subscriptions-membership-${kind}`, {
    subject,
    message,
    action: link ? { url: link.href, label: actionLabel } : undefined,
  })
  // Keep the receipt after Stripe's webhook retries or the scheduled task's lookback window.
  await kv.set(key, true)
}
