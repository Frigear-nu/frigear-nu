import { createHash } from 'node:crypto'
import { kv } from '@nuxthub/kv'
import type Stripe from 'stripe'
import { resolvePlanKey } from '../../utils/plans'
import { dispatchMembershipEmail, membershipEmailLinks, membershipEmailRecipient } from '../utils/subscription-email'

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
    const ttl = Math.ceil((Date.UTC(year, month + 1, 1) - now.getTime()) / 1000)
    const stripe = useStripe()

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
        const key = `subscriptions:card-expiry:${customer.id}:${digest}:${year}-${month}`
        try {
          if (await kv.has(key)) continue
          const user = await getStripeCustomerUser(customer.id)
          const recipient = user && await membershipEmailRecipient(user.id)
          if (!recipient) continue
          const da = recipient.locale === 'da'
          await dispatchMembershipEmail(recipient, 'subscriptions-card-expiry', {
            subject: da ? 'Dit betalingskort udløber snart' : 'Your payment card expires soon',
            message: da
              ? 'Kortet til dit medlemskab udløber ved udgangen af denne måned. Opdater kortet for at fortsætte dit medlemskab.'
              : 'The card used for your membership expires at the end of this month. Update your card to keep your membership active.',
            action: { url: link.href, label: da ? 'Opdater betalingskort' : 'Update payment card' },
          })
          await kv.set(key, true, { ttl })
          result.sent++
        }
        catch {
          result.failed++
          console.error(`[@frigear-nu-subscriptions] Could not send a card expiry reminder for subscription ${subscription.id}.`)
        }
      }
    }
    return { result }
  },
})
