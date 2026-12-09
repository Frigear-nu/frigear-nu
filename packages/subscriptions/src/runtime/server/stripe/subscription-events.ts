import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { defineStripeEventHandler } from '@frigear-nu/stripe/utils'
import type Stripe from 'stripe'
import { isEntitledRow, resolvePlanKey } from '../../utils/plans'
import { queueMembershipWelcome, sendQueuedMembershipWelcome } from '../utils/membership-welcome'

type SubscriptionEventType
  = | 'customer.subscription.created'
    | 'customer.subscription.updated'
    | 'customer.subscription.deleted'
    | 'customer.subscription.paused'
    | 'customer.subscription.resumed'

const toDate = (seconds: number | null | undefined) => (typeof seconds === 'number' ? new Date(seconds * 1000) : null)

// Idempotent upsert keyed by the Stripe subscription id. Rows are never deleted: a deleted/ended
// subscription only gets `endedAt`. Prices outside every configured plan are stored with `planKey = null`.
export default defineStripeEventHandler<SubscriptionEventType>(async (event, ctx) => {
  if (ctx.userId === null) {
    console.warn(`[@frigear-nu/subscriptions] Ignoring ${event.type} (${event.id}): no local user is linked to the Stripe customer.`)
    return
  }
  await syncStripeMembership(event.data.object, ctx.userId, event.type, ctx.account.id)
})

/** `accountId` is the Stripe account the subscription lives in, stored with dynamic Stripe accounts only. */
export async function syncStripeMembership(
  subscription: Stripe.Subscription,
  userId: number,
  eventType: SubscriptionEventType | 'checkout',
  accountId?: string,
) {
  const items = subscription.items?.data ?? []
  const first = items[0]
  const priceId = first?.price?.id ?? ''
  const plans = useRuntimeConfig().subscriptions?.plans ?? {}
  const planKey = first?.price
    ? resolvePlanKey(plans, { id: first.price.id, lookupKey: first.price.lookup_key })
    : null

  const starts = items.map(item => item.current_period_start).filter((v): v is number => typeof v === 'number')
  const ends = items.map(item => item.current_period_end).filter((v): v is number => typeof v === 'number')

  const endedAt = toDate(subscription.ended_at)
    ?? (eventType === 'customer.subscription.deleted' ? toDate(subscription.canceled_at) ?? new Date() : null)

  const values = {
    userId,
    planKey,
    priceId,
    status: eventType === 'customer.subscription.deleted' ? 'canceled' : subscription.status,
    cancelAtPeriodEnd: subscription.cancel_at_period_end ?? false,
    currentPeriodStart: starts.length ? toDate(Math.min(...starts)) : null,
    currentPeriodEnd: ends.length ? toDate(Math.max(...ends)) : null,
    endedAt,
    rawItems: items.map(item => ({
      id: item.id,
      priceId: item.price.id,
      lookupKey: item.price.lookup_key ?? null,
      quantity: item.quantity ?? null,
    })),
    ...subscriptionsAccountValues(accountId),
  }

  const welcome = useRuntimeConfig().subscriptions.welcomeEmail && isEntitledRow(values)
    && (planKey !== null || Object.keys(plans).length === 0)
    && (eventType === 'checkout' || eventType === 'customer.subscription.created' || eventType === 'customer.subscription.updated')
  if (welcome) {
    const [previous] = await db.select({ status: schema.subscriptions.status }).from(schema.subscriptions)
      .where(eq(schema.subscriptions.id, subscription.id)).limit(1)
    if (!previous || previous.status === 'incomplete') await queueMembershipWelcome(subscription.id)
  }

  await db.insert(schema.subscriptions)
    .values({ id: subscription.id, ...values })
    .onConflictDoUpdate({ target: schema.subscriptions.id, set: { ...values, updatedAt: new Date() } })
  if (welcome) await sendQueuedMembershipWelcome(subscription.id, userId)
}
