import { defineStripeEventHandler } from '@frigear-nu/stripe/utils'
import { syncStripeMembership } from './subscription-events'

export default defineStripeEventHandler<'checkout.session.completed' | 'checkout.session.async_payment_succeeded'>(async ({ data: { object: session } }, ctx) => {
  if (!useRuntimeConfig(ctx.event).subscriptions.welcomeEmail || session.mode !== 'subscription') return
  if (session.payment_status !== 'paid' && session.payment_status !== 'no_payment_required') return

  const subscriptionId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id
  const customerId = typeof session.customer === 'string' ? session.customer : session.customer?.id
  if (!subscriptionId || !customerId) return

  // A checkout integration may have provisioned and linked this user earlier in the handler chain.
  const userId = ctx.userId ?? (await getStripeCustomerUser(customerId, { account: ctx.account.id }))?.id
  if (userId === undefined) return
  const subscription = await ctx.stripe.subscriptions.retrieve(subscriptionId)
  const owner = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer?.id
  if (owner !== customerId) return
  await syncStripeMembership(subscription, userId, 'checkout', ctx.account.id)
})
