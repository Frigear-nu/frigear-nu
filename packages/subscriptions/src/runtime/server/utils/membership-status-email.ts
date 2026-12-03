import { db, schema } from '@nuxthub/db'
import { kv } from '@nuxthub/kv'
import { and, eq } from 'drizzle-orm'
import { subscriptionsEntitledWhere } from './subscriptions'
import { dispatchMembershipEmail, membershipEmailLinks, membershipEmailRecipient } from './subscription-email'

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
  const da = recipient.locale === 'da'
  const failed = kind === 'payment-failed'
  await dispatchMembershipEmail(recipient, `subscriptions-membership-${kind}`, {
    subject: failed
      ? (da ? 'Betalingen for dit medlemskab mislykkedes' : 'Your membership payment failed')
      : (da ? 'Dit medlemskab er ophørt' : 'Your membership has ended'),
    message: failed
      ? (da ? 'Vi kunne ikke gennemføre betalingen for at forny dit medlemskab. Du kan opdatere dit betalingskort.' : 'We could not process your membership renewal payment. You can update your payment card.')
      : (da ? 'Dit medlemskab er ophørt. Du kan se dine medlemsmuligheder på din medlemskabsside.' : 'Your membership has ended. You can review your options on your membership page.'),
    action: link
      ? {
          url: link.href,
          label: failed
            ? (da ? 'Opdater betalingskort' : 'Update payment card')
            : (da ? 'Se dit medlemskab' : 'View your membership'),
        }
      : undefined,
  })
  await kv.set(key, true)
}
