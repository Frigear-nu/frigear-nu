import { createHash } from 'node:crypto'
import { kv } from '@nuxthub/kv'
import type Stripe from 'stripe'
import { resolvePlanKey } from '../../utils/plans'
import { dispatchMembershipEmail, membershipEmailLinks, membershipEmailRecipient, subscriptionEmailMessages } from '../utils/subscription-email'

type BillingMethod = Stripe.PaymentMethod | Stripe.CustomerSource | string | null

function storedCard(method: BillingMethod) {
  if (!method || typeof method === 'string') return
  if (method.object === 'card') return method
  if ((method.object === 'payment_method' || method.object === 'source') && method.type === 'card') return method.card
}

export default defineTask({
  meta: {
    name: 'subscriptions:card-expiry',
    description: 'Remind members before the card used for renewal expires.',
  },
  async run({ payload }) {
    const config = useRuntimeConfig()
    const result = { sent: 0, failed: 0 }
    if (!config.subscriptions.cardExpiryEmail) return { result }

    const { membership, portal } = membershipEmailLinks(config)
    const link = portal ?? membership
    if (!link) return { result }
    const plans = config.subscriptions.plans
    const restrictPlans = Object.keys(plans).length > 0
    const timestamp = typeof payload?.now === 'string' ? Date.parse(payload.now) : NaN
    const now = new Date(Number.isFinite(timestamp) ? timestamp : Date.now())
    const year = now.getUTCFullYear()
    const month = now.getUTCMonth() + 1
    // Every Stripe account: the one account in static mode, the resolver's `list()` with dynamic accounts.
    const accountIds = await listStripeAccountIds()
    if (!accountIds) {
      console.warn('[@frigear-nu/subscriptions] Skipping card expiry reminders: the Stripe account resolver has no `list()`.')
      return { result }
    }
    const dynamic = getStripeAccountsMode() === 'dynamic'

    for (const accountId of accountIds) {
      let stripe: Stripe
      try {
        stripe = (await useStripeAccount(accountId)).stripe
      }
      catch (error) {
        // One misconfigured tenant must not stop the others.
        if (!dynamic) throw error
        console.error(`[@frigear-nu/subscriptions] Skipping card expiry reminders of Stripe account "${accountId}":`, error instanceof Error ? error.message : error)
        continue
      }
      for (const status of ['active', 'trialing'] as const) {
        const subscriptions = stripe.subscriptions.list({
          status,
          collection_method: 'charge_automatically',
          limit: 100,
          expand: [
            'data.default_payment_method',
            'data.default_source',
            'data.customer.invoice_settings.default_payment_method',
            'data.customer.default_source',
          ],
        })
        for await (const subscription of subscriptions) {
          if (subscription.cancel_at_period_end || subscription.cancel_at || subscription.ended_at) continue
          if (restrictPlans && !subscription.items.data.some(({ price }) => resolvePlanKey(plans, { id: price.id, lookupKey: price.lookup_key }))) continue
          const customer = subscription.customer
          if (typeof customer === 'string' || customer.deleted) continue
          // Respect Stripe's billing precedence. A non-card default does not fall back to another saved card.
          const method = subscription.default_payment_method ?? subscription.default_source
            ?? customer.invoice_settings.default_payment_method ?? customer.default_source
          const card = storedCard(method)
          if (card?.exp_month !== month || card.exp_year !== year) continue
          const cardId = card.fingerprint ?? (typeof method === 'object' && method?.id)
          if (!cardId) continue
          const digest = createHash('sha256').update(cardId).digest('hex')
          // Static keys are unchanged; customer ids belong to one account, so dynamic keys carry it too.
          const key = `subscriptions:card-expiry:${dynamic ? `${accountId}:` : ''}${customer.id}:${digest}:${year}-${month}`
          try {
            if (await kv.has(key)) continue
            const user = await getStripeCustomerUser(customer.id, { account: accountId })
            const recipient = user && await membershipEmailRecipient(user.id)
            if (!recipient) continue
            const { subject, message, actionLabel } = subscriptionEmailMessages[recipient.locale].cardExpiry
            await dispatchMembershipEmail(recipient, 'subscriptions-card-expiry', {
              subject,
              message,
              action: { url: link.href, label: actionLabel },
            })
            await kv.set(key, true)
            result.sent++
          }
          catch {
            result.failed++
            console.error(`[@frigear-nu-subscriptions] Could not send a card expiry reminder for subscription ${subscription.id}.`)
          }
        }
      }
    }
    return { result }
  },
})
