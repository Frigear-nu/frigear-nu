import { and, eq } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'
import { kv } from '@nuxthub/kv'
import { defineStripeEventHandler } from '@frigear-nu/stripe/utils'
import { formatMoney } from '@frigear-nu/ui/money'
import type Stripe from 'stripe'
import { resolvePlanKey } from '../../utils/plans'
import { membershipInvoiceSubscriptionId } from '../utils/membership-invoice'
import { escapeSubscriptionEmailHtml } from '../utils/subscription-email'

const ALERT_RECEIPT_TTL = 60 * 60 * 24 * 30

export default defineStripeEventHandler<'invoice.payment_failed'>(async ({ data: { object: invoice }, id }, ctx) => {
  const config = useRuntimeConfig(ctx.event)
  const { email, slackWebhookUrl, adminOrigin } = config.subscriptions.paymentFailureAlerts
  if ((!email && !slackWebhookUrl) || ctx.userId === null || !invoice.id || invoice.amount_due <= 0) return

  const subscriptionId = membershipInvoiceSubscriptionId(invoice)
  if (!subscriptionId) return

  const [user] = await db.select({ name: schema.users.name }).from(schema.users)
    .where(eq(schema.users.id, ctx.userId)).limit(1)
  if (!user) return
  const [subscription] = await db.select({ planKey: schema.subscriptions.planKey }).from(schema.subscriptions)
    .where(and(eq(schema.subscriptions.id, subscriptionId), eq(schema.subscriptions.userId, ctx.userId))).limit(1)

  const plans = config.subscriptions.plans
  let planKey = subscription?.planKey
  if (!planKey && Object.keys(plans).length) {
    // Stripe may deliver the invoice event before the subscription event has reached this app.
    const remote = await ctx.stripe.subscriptions.retrieve(subscriptionId)
    planKey = remote.items.data.map(({ price }) => resolvePlanKey(plans, { id: price.id, lookupKey: price.lookup_key })).find(Boolean)
    if (!planKey) return
  }

  const publicConfig = config.public as typeof config.public & { siteUrl?: string }
  const admins = publicConfig.users?.pages?.admin || '/admin/users'
  const origin = URL.parse(adminOrigin || publicConfig.siteUrl || getRequestURL(ctx.event).origin)
  if (!origin || !['https:', 'http:'].includes(origin.protocol) || origin.username || origin.password) {
    throw new Error('Invalid admin origin for payment alerts.')
  }
  const url = new URL(`${admins.replace(/\/+$/, '')}/${ctx.userId}`, origin.origin)

  const reason = await failureReason(ctx.stripe, invoice)
  const subject = 'Membership payment failed'
  const lines = [
    subject,
    `Member: ${user.name}`,
    `Plan: ${planKey ? plans[planKey]?.label ?? planKey : 'Membership'}`,
    `Amount due: ${formatMoney(invoice.amount_due, invoice.currency, 'en')}`,
    `Stripe reason: ${reason}`,
    `Admin: ${url.href}`,
  ]
  const text = lines.join('\n')
  const deliveries = []
  if (email) {
    deliveries.push(sendAlertOnce(id, 'email', () => dispatchEmailNotification({
      to: email,
      subject,
      text,
      body: `<p>${lines.slice(0, -1).map(escapeSubscriptionEmailHtml).join('<br>')}</p>`
        + `<p><a href="${escapeSubscriptionEmailHtml(url.href)}">Open member in admin</a></p>`,
    })))
  }
  if (slackWebhookUrl) {
    deliveries.push(sendAlertOnce(id, 'slack', () => postToSlack(slackWebhookUrl, {
      text, mrkdwn: false, unfurl_links: false, unfurl_media: false,
    })))
  }
  const results = await Promise.allSettled(deliveries)
  if (results.some(result => result.status === 'rejected')) throw new Error('One or more membership payment alerts failed.')
})

async function failureReason(stripe: Stripe, invoice: Stripe.Invoice): Promise<string> {
  try {
    const payments = invoice.payments?.data ?? (await stripe.invoicePayments.list({ invoice: invoice.id })).data
    const intent = payments.find(payment => payment.is_default)?.payment.payment_intent
      ?? payments.find(payment => payment.payment.payment_intent)?.payment.payment_intent
    const details = typeof intent === 'string' ? await stripe.paymentIntents.retrieve(intent) : intent
    const error = details?.last_payment_error
    return error?.message || error?.decline_code || error?.code || 'Stripe did not provide a reason.'
  }
  catch {
    return 'Stripe did not provide a reason.'
  }
}

// The Stripe webhook retries all handlers when a channel fails. Keep receipts for channels that already sent.
async function sendAlertOnce(eventId: string, channel: 'email' | 'slack', send: () => Promise<unknown>) {
  const key = `subscriptions:payment-alert:${eventId}:${channel}`
  if (await kv.has(key)) return
  await send()
  await kv.set(key, true, { ttl: ALERT_RECEIPT_TTL })
}
