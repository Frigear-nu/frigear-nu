import { and, eq } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'
import { defineStripeEventHandler } from '@frigear-nu/stripe/utils'
import { resolvePlanKey } from '../../utils/plans'
import { membershipInvoiceSubscriptionId } from '../utils/membership-invoice'
import { sendMembershipStatusEmail } from '../utils/membership-status-email'

export default defineStripeEventHandler<'invoice.payment_failed' | 'customer.subscription.deleted'>(async (event, ctx) => {
  const config = useRuntimeConfig(ctx.event)
  if (!config.subscriptions.membershipStatusEmails || ctx.userId === null) return

  const plans = config.subscriptions.plans
  const restrictPlans = Object.keys(plans).length > 0
  const now = new Date()
  if (event.type === 'customer.subscription.deleted') {
    const subscription = event.data.object
    if (subscription.status === 'incomplete_expired') return
    if (restrictPlans && !subscription.items.data.some(({ price }) => resolvePlanKey(plans, { id: price.id, lookupKey: price.lookup_key }))) return
    await sendMembershipStatusEmail(ctx.userId, 'ended', subscription.id, config, now)
    return
  }

  const invoice = event.data.object
  if (!invoice.id || invoice.billing_reason !== 'subscription_cycle' || invoice.collection_method !== 'charge_automatically' || invoice.amount_due <= 0) return
  const id = membershipInvoiceSubscriptionId(invoice)
  if (!id) return
  const table = schema.subscriptions
  const [stored] = await db.select({ planKey: table.planKey, endedAt: table.endedAt }).from(table)
    .where(and(eq(table.id, id), eq(table.userId, ctx.userId))).limit(1)
  if (stored?.endedAt) return
  if (restrictPlans && (!stored?.planKey || !Object.hasOwn(plans, stored.planKey))) {
    // The failed invoice can arrive before the first local subscription update.
    const subscription = await ctx.stripe.subscriptions.retrieve(id)
    if (!subscription.items.data.some(({ price }) => resolvePlanKey(plans, { id: price.id, lookupKey: price.lookup_key }))) return
  }
  await sendMembershipStatusEmail(ctx.userId, 'payment-failed', invoice.id, config, now)
})
