import { fileURLToPath } from 'node:url'
import { rm } from 'node:fs/promises'
import { afterAll, describe, it, expect } from 'vitest'
import { $fetch, fetch, setup } from '@nuxt/test-utils/e2e'
import { eventId, getStripeCalls, iso, makeEvent, postWebhook, subscriptionObject } from './helpers'
import { authApi } from '@frigear-nu/auth/api'
import { usersApi } from '@frigear-nu/users/api'
import { apiClient, expectApiError } from '@frigear-nu/module-kit/testing'
import { subscriptionsApi } from '../src/runtime/utils/api'

type Row = {
  id: string
  userId: number
  planKey: string | null
  priceId: string
  status: string
  cancelAtPeriodEnd: boolean
  currentPeriodStart: string | null
  currentPeriodEnd: string | null
  endedAt: string | null
  source: string
}

async function registerUser(name: string, email: string, customerId?: string) {
  const response = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, email, password: 'supersecret123' }),
  })
  expect(response.status, await response.clone().text()).toBe(201)
  const cookie = response.headers.get('set-cookie')!
  const { id } = await $fetch<{ id: number }>('/api/test/link', { method: 'POST', body: { email, customerId: customerId ?? `cus_${email}` } })
  return { cookie, id, customerId: customerId ?? `cus_${email}` }
}

const sendSubscription = async (type: string, name: string, options: Parameters<typeof subscriptionObject>[0]) => {
  const response = await postWebhook(makeEvent(eventId(name), type, subscriptionObject(options)))
  expect(response.status, await response.clone().text()).toBe(200)
}

const rows = () => $fetch<Row[]>('/api/test/subscriptions')
const row = async (id: string) => (await rows()).find(item => item.id === id)
const welcomeEmails = async (email: string) =>
  (await $fetch<Array<{ to: string, subject: string, text: string, locale: string }>>('/api/test/welcome-emails')).filter(message => message.to === email)
const statusEmails = async (email: string, now?: string) =>
  (await $fetch<Array<{ to: string, subject: string, text: string, locale: string }>>('/api/test/membership-emails', {
    method: 'POST', body: { now },
  })).filter(message => message.to === email)

describe('subscriptions (authenticated, database-backed)', async () => {
  const rootDir = fileURLToPath(new URL('./fixtures/authenticated', import.meta.url))
  const dataDir = fileURLToPath(new URL('./fixtures/authenticated/.data', import.meta.url))
  await rm(dataDir, { recursive: true, force: true })
  afterAll(() => rm(dataDir, { recursive: true, force: true }))

  await setup({ rootDir, dev: true, serverStartTimeout: 180_000, setupTimeout: 240_000 })

  describe('webhook handlers', () => {
    it('sends a welcome at activation and retries a failed email without repeating it on renewal', async () => {
      const email = 'welcome-retry@example.com'
      const user = await registerUser('New Member', email)
      const membership = { id: `sub_${eventId('welcome-retry')}`, customer: user.customerId, priceId: 'price_member_m', lookupKey: 'member_monthly' }
      await sendSubscription('customer.subscription.created', 'welcome-incomplete', { ...membership, status: 'incomplete' })
      expect(await welcomeEmails(email)).toHaveLength(0)

      const event = makeEvent(eventId('welcome-active'), 'customer.subscription.updated', subscriptionObject(membership))
      expect((await postWebhook(event)).status).toBe(500)
      expect((await row(membership.id))?.status).toBe('active')
      expect((await postWebhook(event)).status).toBe(200)
      await sendSubscription('customer.subscription.updated', 'welcome-renewal', { ...membership, end: 1705000000 })
      expect(await welcomeEmails(email)).toEqual([
        { to: email, locale: 'en', subject: 'Welcome to your membership!', text: expect.stringContaining('Hi New Member,') },
      ])
    })

    it('welcomes a linked Checkout customer when Checkout arrives before the subscription event', async () => {
      const email = 'welcome-checkout@example.com'
      const user = await registerUser('Checkout Member', email, 'cus_welcome_checkout')
      const id = `sub_welcome_checkout_${eventId('session')}`
      const session = { object: 'checkout.session', id: 'cs_welcome', mode: 'subscription', customer: user.customerId, subscription: id }
      const unpaid = await postWebhook(makeEvent(eventId('checkout-unpaid'), 'checkout.session.completed', { ...session, payment_status: 'unpaid' }))
      expect(unpaid.status).toBe(200)
      expect(await welcomeEmails(email)).toHaveLength(0)
      const paid = await postWebhook(makeEvent(eventId('checkout-paid'), 'checkout.session.async_payment_succeeded', { ...session, payment_status: 'paid' }))
      expect(paid.status, await paid.clone().text()).toBe(200)
      await sendSubscription('customer.subscription.created', 'welcome-checkout-created', { id, customer: user.customerId, priceId: 'price_member_m', lookupKey: 'member_monthly' })
      expect(await welcomeEmails(email)).toHaveLength(1)
    })

    it('alerts staff about a failed membership payment and retries only the channel that failed', async () => {
      const user = await registerUser('Payment Alert', 'payment-alert@example.com')
      await sendSubscription('customer.subscription.created', 'alert-subscription', {
        id: 'sub_alert', customer: user.customerId, priceId: 'price_member_m', lookupKey: 'member_monthly',
      })
      const invoice = { object: 'invoice', id: 'in_alert', customer: user.customerId, amount_due: 500, currency: 'usd' }
      const getAlerts = () => $fetch<{ email: Array<{ to: string, text: string }>, slack: Array<{ text: string }>, slackAttempts: number }>('/api/test/payment-alerts')

      expect((await postWebhook(makeEvent(eventId('one-off-alert'), 'invoice.payment_failed', invoice))).status).toBe(200)
      expect(await getAlerts()).toEqual({ email: [], slack: [], slackAttempts: 0 })

      const event = makeEvent(eventId('payment-alert'), 'invoice.payment_failed', {
        ...invoice,
        parent: { subscription_details: { subscription: 'sub_alert' } },
      })
      expect((await postWebhook(event)).status).toBe(500)
      const retry = await postWebhook(event)
      expect(retry.status, await retry.clone().text()).toBe(200)
      expect(await (await postWebhook(event)).json()).toMatchObject({ duplicate: true })

      const alerts = await getAlerts()
      expect(alerts.slackAttempts).toBe(2)
      expect(alerts.email).toHaveLength(1)
      expect(alerts.slack).toHaveLength(1)
      expect(alerts.email[0]?.to).toBe('economy@example.test')
      const text = alerts.slack[0]?.text
      expect(text).toContain('Member: Payment Alert')
      expect(text).toContain('Plan: Member')
      expect(text).toContain('Amount due: $5.00')
      expect(text).toContain('Stripe reason: Your card was declined.')
      expect(text).toContain(`https://example.test/admin/users/${user.id}`)
      expect(alerts.email[0]?.text).toBe(text)
    })

    it('sends one localized payment failure notice per renewal invoice and an end notice when membership ends', async () => {
      const email = 'membership-status@example.com'
      const user = await registerUser('Membership Status', email)
      await $fetch(usersApi.me.locale, { method: 'PUT', body: { locale: 'da' }, headers: { cookie: user.cookie } })
      const membership = { id: `sub_${eventId('status')}`, customer: user.customerId, priceId: 'price_member_m', lookupKey: 'member_monthly' }
      await sendSubscription('customer.subscription.created', 'status-start', membership)
      const invoice = {
        object: 'invoice',
        id: `in_${eventId('status')}`,
        customer: user.customerId,
        amount_due: 500,
        currency: 'usd',
        collection_method: 'charge_automatically',
        parent: { subscription_details: { subscription: membership.id } },
      }
      const fail = async (name: string, reason: string) => {
        const response = await postWebhook(makeEvent(eventId(name), 'invoice.payment_failed', { ...invoice, billing_reason: reason }))
        expect(response.status, await response.clone().text()).toBe(200)
      }
      await fail('status-initial', 'subscription_create')
      expect(await statusEmails(email)).toHaveLength(0)
      await fail('status-renewal', 'subscription_cycle')
      await fail('status-renewal-retry', 'subscription_cycle')
      expect(await statusEmails(email)).toEqual([
        { to: email, locale: 'da', subject: 'Betalingen for dit medlemskab mislykkedes', text: expect.stringContaining('Opdater betalingskort: https://billing.stripe.com/p/login/test_link') },
      ])
      await sendSubscription('customer.subscription.updated', 'status-scheduled-end', { ...membership, cancelAtPeriodEnd: true })
      expect(await statusEmails(email)).toHaveLength(1)
      await sendSubscription('customer.subscription.deleted', 'status-ended', { ...membership, status: 'canceled' })
      await sendSubscription('customer.subscription.deleted', 'status-ended-repeat', { ...membership, status: 'canceled' })
      expect(await statusEmails(email)).toEqual([
        expect.objectContaining({ locale: 'da', subject: 'Betalingen for dit medlemskab mislykkedes' }),
        { to: email, locale: 'da', subject: 'Dit medlemskab er ophørt', text: expect.stringContaining('Se dit medlemskab: https://example.test/account/membership#membership-billing') },
      ])
    })

    it('inserts a subscription for a known user, resolving the plan by lookup key', async () => {
      const user = await registerUser('Ada', 'ada@example.com')
      await sendSubscription('customer.subscription.created', 'create', {
        id: 'sub_create', customer: user.customerId, priceId: 'price_member_y', lookupKey: 'member_yearly', status: 'trialing',
      })

      const stored = await row('sub_create')
      expect(stored).toMatchObject({ userId: user.id, planKey: 'member', priceId: 'price_member_y', status: 'trialing', cancelAtPeriodEnd: false, endedAt: null })
      expect(stored?.currentPeriodStart).toBe(iso(1700000000))
      expect(stored?.currentPeriodEnd).toBe(iso(1702592000))
    })

    it('resolves the plan by price id', async () => {
      const user = await registerUser('Patron', 'patron@example.com')
      await sendSubscription('customer.subscription.created', 'patron', { id: 'sub_patron', customer: user.customerId, priceId: 'price_patron_y' })
      expect(await row('sub_patron')).toMatchObject({ planKey: 'patron' })
    })

    it('updates the same row (no duplicates) on later events', async () => {
      const user = await registerUser('Grace', 'grace@example.com')
      await sendSubscription('customer.subscription.created', 'u1', { id: 'sub_update', customer: user.customerId, priceId: 'price_member_m', lookupKey: 'member_monthly' })
      await sendSubscription('customer.subscription.updated', 'u2', {
        id: 'sub_update', customer: user.customerId, priceId: 'price_patron_y', status: 'past_due', cancelAtPeriodEnd: true, end: 1705000000,
      })

      const matching = (await rows()).filter(item => item.id === 'sub_update')
      expect(matching).toHaveLength(1)
      expect(matching[0]).toMatchObject({ planKey: 'patron', status: 'past_due', cancelAtPeriodEnd: true, currentPeriodEnd: iso(1705000000) })
    })

    it('keeps the row and sets endedAt when a subscription is deleted', async () => {
      const user = await registerUser('Hedy', 'hedy@example.com')
      await sendSubscription('customer.subscription.created', 'd1', { id: 'sub_deleted', customer: user.customerId, priceId: 'price_member_m', lookupKey: 'member_monthly' })
      await sendSubscription('customer.subscription.deleted', 'd2', { id: 'sub_deleted', customer: user.customerId, priceId: 'price_member_m', lookupKey: 'member_monthly', status: 'canceled', endedAt: 1710000000 })

      const stored = await row('sub_deleted')
      expect(stored).toMatchObject({ status: 'canceled', endedAt: iso(1710000000) })
    })

    it('ignores events for an unknown customer without failing the webhook', async () => {
      await sendSubscription('customer.subscription.created', 'nobody', { id: 'sub_nobody', customer: 'cus_does_not_exist', priceId: 'price_member_m' })
      expect(await row('sub_nobody')).toBeUndefined()
    })

    it('stores unknown prices with planKey null', async () => {
      const user = await registerUser('Unknown', 'unknown-price@example.com')
      await sendSubscription('customer.subscription.created', 'unk', { id: 'sub_unknown_price', customer: user.customerId, priceId: 'price_not_configured', lookupKey: 'other' })
      expect(await row('sub_unknown_price')).toMatchObject({ planKey: null, priceId: 'price_not_configured', status: 'active' })
    })

    it('handles paused and resumed events', async () => {
      const user = await registerUser('Pause', 'pause@example.com')
      await sendSubscription('customer.subscription.paused', 'p1', { id: 'sub_pause', customer: user.customerId, priceId: 'price_member_m', lookupKey: 'member_monthly', status: 'paused' })
      expect(await row('sub_pause')).toMatchObject({ status: 'paused' })
      await sendSubscription('customer.subscription.resumed', 'p2', { id: 'sub_pause', customer: user.customerId, priceId: 'price_member_m', lookupKey: 'member_monthly', status: 'active' })
      expect(await row('sub_pause')).toMatchObject({ status: 'active' })
    })
  })

  describe('protected routes', () => {
    it('rejects anonymous access with 401', async () => {
      await expect($fetch(subscriptionsApi.me.subscriptions)).rejects.toMatchObject({ statusCode: 401 })
      await expect($fetch(subscriptionsApi.me.checkout, { method: 'POST', body: { planKey: 'member' } })).rejects.toMatchObject({ statusCode: 401 })
      await expect($fetch(subscriptionsApi.me.portal, { method: 'POST', body: {} })).rejects.toMatchObject({ statusCode: 401 })
    })
  })

  describe('GET /api/subscriptions/plans', () => {
    it('lists configured plans with live prices from Stripe, filtered by the policy hook', async () => {
      const { plans } = await $fetch<{ plans: Array<{ key: string, label: string, description?: string, rank: number, prices: Array<Record<string, unknown>> }> }>(subscriptionsApi.plans)

      // `secret` is hidden by the fixture's `subscriptions:plans:filter` hook.
      expect(plans.map(plan => plan.key)).toEqual(['member', 'patron'])
      expect(plans[0]).toMatchObject({ key: 'member', label: 'Member', description: 'Basic membership', rank: 1 })
      expect(plans[0]!.prices).toEqual(expect.arrayContaining([
        { id: 'price_member_m', amount: 500, currency: 'usd', interval: 'month', intervalCount: 1, trialPeriodDays: null, lookupKey: 'member_monthly' },
        { id: 'price_member_y', amount: 5000, currency: 'usd', interval: 'year', intervalCount: 1, trialPeriodDays: 14, lookupKey: 'member_yearly' },
      ]))
      expect(plans[1]).toMatchObject({ key: 'patron', label: 'Patron', rank: 2 })
      expect(plans[1]!.prices).toEqual([{ id: 'price_patron_y', amount: 20000, currency: 'usd', interval: 'year', intervalCount: 1, trialPeriodDays: null, lookupKey: null }])
    })

    it('lets the policy hook adjust the response per request', async () => {
      const { plans } = await $fetch<{ plans: Array<{ key: string }> }>(`${subscriptionsApi.plans}?hide=member`)
      expect(plans.map(plan => plan.key)).toEqual(['patron', 'secret'])
    })

    it('caches Stripe lookups', async () => {
      await $fetch(subscriptionsApi.plans)
      await getStripeCalls(true)
      await $fetch(subscriptionsApi.plans)
      expect((await getStripeCalls()).filter(call => call.path.startsWith('/v1/prices'))).toHaveLength(0)
    })
  })

  describe('GET /api/subscriptions/me', () => {
    it('returns the user\'s subscriptions and the derived active plan', async () => {
      const user = await registerUser('Me', 'me@example.com')
      expect(await $fetch(subscriptionsApi.me.subscriptions, { headers: { cookie: user.cookie } })).toEqual({ subscriptions: [], activePlan: null })

      await sendSubscription('customer.subscription.created', 'me1', { id: 'sub_me', customer: user.customerId, priceId: 'price_member_m', lookupKey: 'member_monthly' })
      const me = await $fetch<{ subscriptions: Array<Record<string, unknown>>, activePlan: string | null }>(subscriptionsApi.me.subscriptions, { headers: { cookie: user.cookie } })
      expect(me.activePlan).toBe('member')
      expect(me.subscriptions).toEqual([{
        id: 'sub_me',
        planKey: 'member',
        priceId: 'price_member_m',
        status: 'active',
        cancelAtPeriodEnd: false,
        currentPeriodStart: iso(1700000000),
        currentPeriodEnd: iso(1702592000),
        endedAt: null,
        source: 'stripe',
      }])
    })
  })

  describe('POST /api/subscriptions/me/checkout', () => {
    it('creates a Stripe Checkout session for a new subscriber with default URLs', async () => {
      const user = await registerUser('Buyer', 'buyer@example.com')
      await getStripeCalls(true)

      const result = await $fetch<{ url: string }>(subscriptionsApi.me.checkout, {
        method: 'POST', headers: { cookie: user.cookie }, body: { planKey: 'patron' },
      })
      expect(result.url).toBe('https://checkout.stripe.test/c/cs_test_1')

      const call = (await getStripeCalls()).find(item => item.path === '/v1/checkout/sessions')!
      expect(call.params).toMatchObject({
        'mode': 'subscription',
        'customer': user.customerId,
        'line_items[0][price]': 'price_patron_y',
        'client_reference_id': String(user.id),
        'subscription_data[metadata][planKey]': 'patron',
      })
      expect(call.params.success_url).toMatch(/\/account\/membership\/success$/)
      expect(call.params.cancel_url).toMatch(/\/account\/membership\/cancel$/)
    })

    it('requires a priceId when a plan has several prices, and accepts one that belongs to it', async () => {
      const user = await registerUser('Multi', 'multi@example.com')
      await expect($fetch(subscriptionsApi.me.checkout, { method: 'POST', headers: { cookie: user.cookie }, body: { planKey: 'member' } }))
        .rejects.toMatchObject({ statusCode: 400 })
      const ok = await $fetch<{ url: string }>(subscriptionsApi.me.checkout, { method: 'POST', headers: { cookie: user.cookie }, body: { planKey: 'member', priceId: 'price_member_y' } })
      expect(ok.url).toContain('checkout.stripe.test')
    })

    it('rejects unknown plans/prices, hidden plans, and invalid bodies', async () => {
      const user = await registerUser('Bad', 'bad@example.com')
      const post = (body: Record<string, unknown>) => $fetch(subscriptionsApi.me.checkout, { method: 'POST', headers: { cookie: user.cookie }, body })
      await expect(post({ planKey: 'nope' })).rejects.toMatchObject({ statusCode: 400 })
      await expect(post({ priceId: 'price_nope' })).rejects.toMatchObject({ statusCode: 400 })
      await expect(post({ planKey: 'secret' })).rejects.toMatchObject({ statusCode: 400 })
      await expect(post({})).rejects.toMatchObject({ statusCode: 400 })
    })

    it('accepts relative and same-origin absolute URLs, and rejects other origins', async () => {
      const user = await registerUser('Urls', 'urls@example.com')
      const post = (body: Record<string, unknown>) => $fetch<{ url: string }>(subscriptionsApi.me.checkout, { method: 'POST', headers: { cookie: user.cookie }, body })

      await getStripeCalls(true)
      await post({ planKey: 'patron', successUrl: '/thanks' })
      const call = (await getStripeCalls()).find(item => item.path === '/v1/checkout/sessions')!
      expect(call.params.success_url).toMatch(/^https?:\/\/[^/]+\/thanks$/)

      const origin = new URL(call.params.success_url!).origin
      await expect(post({ planKey: 'patron', successUrl: `${origin}/abs`, cancelUrl: `${origin}/abs-cancel` })).resolves.toHaveProperty('url')
      await expect(post({ planKey: 'patron', successUrl: 'https://evil.example/x' })).rejects.toMatchObject({ statusCode: 400 })
      await expect(post({ planKey: 'patron', cancelUrl: '//evil.example' })).rejects.toMatchObject({ statusCode: 400 })
    })

    it('lets the before-hook deny a checkout', async () => {
      const user = await registerUser('Denied', 'denied@example.com')
      await expect($fetch(subscriptionsApi.me.checkout, {
        method: 'POST', headers: { 'cookie': user.cookie, 'x-deny': '1' }, body: { planKey: 'patron' },
      })).rejects.toMatchObject({ statusCode: 403 })
    })

    it('lets the before-hook adjust the Checkout params', async () => {
      const user = await registerUser('Trial', 'trial@example.com')
      await getStripeCalls(true)
      await $fetch(subscriptionsApi.me.checkout, { method: 'POST', headers: { 'cookie': user.cookie, 'x-trial': '1' }, body: { planKey: 'patron' } })
      const call = (await getStripeCalls()).find(item => item.path === '/v1/checkout/sessions')!
      expect(call.params['subscription_data[trial_period_days]']).toBe('7')
    })

    it('upgrades immediately with always_invoice proration when moving to a higher-ranked plan', async () => {
      const user = await registerUser('Up', 'up@example.com')
      await sendSubscription('customer.subscription.created', 'up', { id: 'sub_up', customer: user.customerId, priceId: 'price_member_m', lookupKey: 'member_monthly' })
      await getStripeCalls(true)

      const result = await $fetch(subscriptionsApi.me.checkout, { method: 'POST', headers: { cookie: user.cookie }, body: { planKey: 'patron' } })
      expect(result).toEqual({ updated: true, kind: 'upgrade' })

      const calls = await getStripeCalls()
      expect(calls.some(call => call.path === '/v1/checkout/sessions')).toBe(false)
      const update = calls.find(call => call.method === 'POST' && call.path === '/v1/subscriptions/sub_up')!
      expect(update.params).toMatchObject({
        'proration_behavior': 'always_invoice',
        'items[0][id]': 'si_1',
        'items[0][price]': 'price_patron_y',
      })
    })

    it('schedules a downgrade at period end when moving to a lower-ranked plan', async () => {
      const user = await registerUser('Down', 'down@example.com')
      await sendSubscription('customer.subscription.created', 'down', { id: 'sub_down', customer: user.customerId, priceId: 'price_patron_y' })
      await getStripeCalls(true)

      const result = await $fetch(subscriptionsApi.me.checkout, { method: 'POST', headers: { cookie: user.cookie }, body: { planKey: 'member', priceId: 'price_member_m' } })
      expect(result).toEqual({ updated: true, kind: 'downgrade' })

      const calls = await getStripeCalls()
      expect(calls.find(call => call.path === '/v1/subscription_schedules' && call.method === 'POST')!.params).toMatchObject({ from_subscription: 'sub_down' })
      const update = calls.find(call => call.path === '/v1/subscription_schedules/sub_sched_1')!
      expect(update.params).toMatchObject({
        'end_behavior': 'release',
        'phases[0][items][0][price]': 'price_patron_y',
        'phases[0][end_date]': '1702592000',
        'phases[1][items][0][price]': 'price_member_m',
        'phases[1][iterations]': '1',
      })
      expect(calls.some(call => call.method === 'POST' && call.path === '/v1/subscriptions/sub_down')).toBe(false)
    })

    it('refuses to subscribe to the price the user already holds', async () => {
      const user = await registerUser('Same', 'same@example.com')
      await sendSubscription('customer.subscription.created', 'same', { id: 'sub_same', customer: user.customerId, priceId: 'price_patron_y' })
      await expect($fetch(subscriptionsApi.me.checkout, { method: 'POST', headers: { cookie: user.cookie }, body: { planKey: 'patron' } }))
        .rejects.toMatchObject({ statusCode: 409 })
    })
  })

  describe('POST /api/subscriptions/me/portal', () => {
    it('creates a billing portal session for the user\'s customer', async () => {
      const user = await registerUser('Portal', 'portal@example.com')
      await getStripeCalls(true)

      const result = await $fetch<{ url: string }>(subscriptionsApi.me.portal, { method: 'POST', headers: { cookie: user.cookie }, body: { returnUrl: '/account/membership' } })
      expect(result.url).toBe('https://billing.stripe.test/p/session')

      const call = (await getStripeCalls()).find(item => item.path === '/v1/billing_portal/sessions')!
      expect(call.params.customer).toBe(user.customerId)
      expect(call.params.return_url).toMatch(/\/account\/membership$/)
    })

    it('rejects a return URL on another origin', async () => {
      const user = await registerUser('Portal2', 'portal2@example.com')
      await expect($fetch(subscriptionsApi.me.portal, { method: 'POST', headers: { cookie: user.cookie }, body: { returnUrl: 'https://evil.example' } }))
        .rejects.toMatchObject({ statusCode: 400 })
    })
  })

  describe('admin membership (staff)', () => {
    const staffHeaders = (cookie: string) => ({ 'cookie': cookie, 'x-staff': '1' })
    // The fixture's staff policy reads the `x-staff` header, which `apiClient` does not send.
    const staffFetch = (cookie: string, method: string, path: string, body?: unknown) => fetch(path, {
      method,
      headers: { ...staffHeaders(cookie), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const entitled = async (userId: number) =>
      (await $fetch<{ has: boolean }>(`/api/test/entitlement?userId=${userId}`)).has
    // The fixture's `member` role is `auto` with `requirements: { subscription: '*' }`.
    const roles = async (cookie: string) => (await $fetch<{ roles?: string[] }>(authApi.me.access, { headers: { cookie } })).roles

    it('filters and counts users by membership before pagination', async () => {
      const staff = await registerUser('Membership filter staff', 'filter-staff@example.com')
      const active = await registerUser('Membership filter active', 'filter-active@example.com')
      const trial = await registerUser('Membership filter trial', 'filter-trial@example.com')
      const expired = await registerUser('Membership filter expired', 'filter-expired@example.com')
      const history = await registerUser('Membership filter history', 'filter-history@example.com')
      const paused = await registerUser('Membership filter paused', 'filter-paused@example.com')
      await sendSubscription('customer.subscription.created', 'filter-active', {
        id: 'sub_filter_active', customer: active.customerId, priceId: 'price_member_m', lookupKey: 'member_monthly',
      })
      await sendSubscription('customer.subscription.created', 'filter-trial', {
        id: 'sub_filter_trial', customer: trial.customerId, priceId: 'price_patron_y', status: 'trialing',
      })
      await sendSubscription('customer.subscription.deleted', 'filter-expired', {
        id: 'sub_filter_expired', customer: expired.customerId, priceId: 'price_patron_y', status: 'canceled', endedAt: 1710000000,
      })
      await sendSubscription('customer.subscription.deleted', 'filter-past', {
        id: 'sub_filter_past', customer: history.customerId, priceId: 'price_patron_y', status: 'canceled', endedAt: 1710000000,
      })
      await sendSubscription('customer.subscription.paused', 'filter-paused', {
        id: 'sub_filter_paused', customer: paused.customerId, priceId: 'price_patron_y', status: 'paused',
      })
      const grant = await staffFetch(staff.cookie, 'POST', subscriptionsApi.admin.membership(history.id), { planKey: 'member' })
      expect(grant.status, await grant.text()).toBe(201)

      const path = `${usersApi.admin.users}?q=Membership+filter&sort=id&order=asc`
      await expectApiError(fetch(`${path}&membership=active`), 401)
      const list = async (filters: string) => {
        const response = await staffFetch(staff.cookie, 'GET', `${path}&${filters}`)
        expect(response.status, await response.clone().text()).toBe(200)
        const result = await response.json() as { total: number, items: { id: number }[], membershipPlans: { value: string, label: string }[] }
        return { total: result.total, ids: result.items.map(item => item.id), plans: result.membershipPlans }
      }

      expect(await list('membership=active&pageSize=1&page=2')).toMatchObject({
        total: 3,
        ids: [trial.id],
        plans: expect.arrayContaining([{ value: 'member', label: 'Member' }, { value: 'patron', label: 'Patron' }]),
      })
      expect(await list('membershipPlan=member')).toMatchObject({ total: 2, ids: [active.id, history.id] })
      expect(await list('membership=expired&membershipPlan=patron')).toMatchObject({ total: 1, ids: [expired.id] })
      expect(await list('membership=none')).toMatchObject({ total: 1, ids: [staff.id] })
    })

    it('requires a signed-in staff member', async () => {
      const target = await registerUser('Target Auth', 'target-auth@example.com')
      const member = await registerUser('Plain', 'plain@example.com')
      const url = subscriptionsApi.admin.membership(target.id)

      await expect($fetch(url)).rejects.toMatchObject({ statusCode: 401 })
      await expect($fetch(url, { method: 'POST', headers: { cookie: member.cookie }, body: { planKey: 'member' } })).rejects.toMatchObject({ statusCode: 403 })
      await expect($fetch(subscriptionsApi.admin.paymentLink(target.id), { method: 'POST', headers: { cookie: member.cookie }, body: { planKey: 'member' } })).rejects.toMatchObject({ statusCode: 403 })
      expect(await entitled(target.id)).toBe(false)
    })

    it('exports all matching members with contact columns only for staff with PII access', async () => {
      const staff = await registerUser('Membership export staff', 'export-staff@example.com')
      const member = await registerUser('Membership export active', 'export-active@example.com')
      await registerUser('Membership export nonmember', 'export-nonmember@example.com')
      const grant = await staffFetch(staff.cookie, 'POST', subscriptionsApi.admin.membership(member.id), { planKey: 'member' })
      expect(grant.status, await grant.text()).toBe(201)

      const url = `${subscriptionsApi.admin.export}?q=Membership+export&membershipPlan=member&page=2&pageSize=1`
      await expectApiError(fetch(url), 401)
      await expectApiError(fetch(url, { headers: { cookie: member.cookie } }), 403)

      const withContact = await staffFetch(staff.cookie, 'GET', url)
      expect(withContact.status, await withContact.clone().text()).toBe(200)
      expect(withContact.headers.get('content-disposition')).toContain('members.csv')
      expect(withContact.headers.get('cache-control')).toBe('no-store')
      const fullCsv = await withContact.text()
      expect(fullCsv.trim().split('\r\n')).toEqual([
        'Name,Email,Phone,Plan,Member since,Renews or expires',
        expect.stringMatching(/^Membership export active,export-active@example\.com,,member,/),
      ])

      const withoutContact = await fetch(url, { headers: { ...staffHeaders(staff.cookie), 'x-no-contact': '1' } })
      expect(withoutContact.status).toBe(200)
      expect((await withoutContact.text()).trim().split('\r\n')).toEqual([
        'Name,Plan,Member since,Renews or expires',
        expect.stringMatching(/^Membership export active,member,/),
      ])

      // Each download is in the audit log: who, how many rows and the filters, never the search text.
      type AuditRow = { action: string, kind: string, module: string, actorId: string | null, credential: string, data: Record<string, unknown> }
      const exported = (await $fetch<AuditRow[]>('/api/test/audit')).filter(entry => entry.action === 'subscriptions.members.exported')
      // Both land in the same second, so match them by content rather than order.
      const entry = (contactColumns: boolean) => ({
        kind: 'download',
        module: 'subscriptions',
        actorId: String(staff.id),
        credential: 'session',
        data: { format: 'csv', rowCount: 1, contactColumns, filters: { membership: 'active', plan: 'member', searched: true } },
      })
      expect(exported).toEqual(expect.arrayContaining([expect.objectContaining(entry(true)), expect.objectContaining(entry(false))]))
      expect(exported).toHaveLength(2)
      expect(JSON.stringify(exported.map(row => row.data))).not.toContain('Membership export')
    })

    it('sends one reminder per period for paid renewal and free expiry', async () => {
      const staff = await registerUser('Reminder Staff', 'reminder-staff@example.com')
      const free = await registerUser('Free Reminder', 'free-reminder@example.com')
      const paid = await registerUser('Paid Reminder', 'paid-reminder@example.com')
      const far = await registerUser('Later Reminder', 'later-reminder@example.com')
      await $fetch(usersApi.me.locale, { method: 'PUT', body: { locale: 'da' }, headers: { cookie: free.cookie } })
      await $fetch(subscriptionsApi.admin.membership(free.id), {
        method: 'POST',
        headers: staffHeaders(staff.cookie),
        body: { planKey: 'member', endsAt: '2040-01-17T00:00:00Z' },
      })

      const periodEnd = (date: string) => Date.parse(date) / 1000
      const membership = { id: `sub_${eventId('reminder')}`, customer: paid.customerId, priceId: 'price_member_m', lookupKey: 'member_monthly' }
      await sendSubscription('customer.subscription.created', 'reminder-soon', {
        ...membership, end: periodEnd('2040-01-15T00:00:00Z'),
      })
      await sendSubscription('customer.subscription.created', 'reminder-later', {
        ...membership, id: `sub_${eventId('reminder-later')}`, customer: far.customerId, end: periodEnd('2040-02-15T00:00:00Z'),
      })

      const run = (now: string) => $fetch<{
        result: { sent: number, failed: number }
        emails: Array<{ to: string, subject: string, text: string, locale: string }>
      }>('/api/test/renewal-reminders', { method: 'POST', body: { now } })
      const first = await run('2040-01-03T00:00:00Z')
      expect(first.result).toEqual({ sent: 2, failed: 0 })
      expect(first.emails).toEqual(expect.arrayContaining([
        { to: 'paid-reminder@example.com', locale: 'en', subject: 'Your membership renews soon', text: expect.stringContaining('https://billing.stripe.com/p/login/test_link') },
        { to: 'free-reminder@example.com', locale: 'da', subject: 'Dit medlemskab udløber snart', text: expect.stringContaining('https://example.test/account/membership#membership-billing') },
      ]))
      expect(first.emails).toHaveLength(2)
      expect((await run('2040-01-04T00:00:00Z')).result).toEqual({ sent: 0, failed: 0 })

      await sendSubscription('customer.subscription.updated', 'reminder-next-period', {
        ...membership, end: periodEnd('2040-01-28T00:00:00Z'),
      })
      const next = await run('2040-01-17T00:00:00Z')
      expect(next.result).toEqual({ sent: 1, failed: 0 })
      expect(next.emails.filter(email => email.to === 'paid-reminder@example.com')).toHaveLength(2)
    })

    it('reminds linked members only about the expiring card used by a renewing membership', async () => {
      const email = 'expiring-card@example.com'
      const user = await registerUser('Expiring Card', email, `cus_${eventId('expiring')}`)
      const optedOut = await registerUser('Replacement Card', 'replacement-card@example.com', `cus_${eventId('replacement')}`)
      await $fetch(usersApi.me.locale, { method: 'PUT', body: { locale: 'da' }, headers: { cookie: user.cookie } })
      const expiring = { id: 'pm_december', object: 'payment_method', type: 'card', card: { exp_year: 2042, exp_month: 12, fingerprint: 'fixture-card' } }
      const replacement = { ...expiring, id: 'pm_replacement', card: { ...expiring.card, exp_year: 2044 } }
      const member = (id: string, customer: string) => ({
        id,
        object: 'subscription',
        status: 'active',
        items: { data: [{ price: { id: 'price_member_m', lookup_key: 'member_monthly' } }] },
        customer: { id: customer, invoice_settings: { default_payment_method: expiring } },
      })
      const subscriptions = [
        member('sub_default_card', user.customerId),
        { ...member('sub_same_card', user.customerId), default_payment_method: { ...expiring, id: 'pm_same_card' } },
        { ...member('sub_new_card', optedOut.customerId), default_payment_method: replacement },
        { ...member('sub_cancels', optedOut.customerId), cancel_at_period_end: true },
        { ...member('sub_other_price', optedOut.customerId), items: { data: [{ price: { id: 'price_other' } }] } },
        member('sub_unlinked', 'cus_missing'),
      ]
      const run = (now: string, cards = subscriptions) => $fetch<{
        result: { sent: number, failed: number }
        emails: Array<{ to: string, subject: string, text: string, locale: string }>
      }>('/api/test/card-expiry', { method: 'POST', body: { now, subscriptions: cards } })
      expect((await run('2042-11-30T08:00:00Z')).result).toEqual({ sent: 0, failed: 0 })
      const first = await run('2042-12-01T08:00:00Z')
      expect(first.result).toEqual({ sent: 1, failed: 0 })
      expect(first.emails).toEqual([
        { to: email, locale: 'da', subject: 'Dit betalingskort udløber snart', text: expect.stringContaining('Opdater betalingskort: https://billing.stripe.com/p/login/test_link') },
      ])
      expect((await run('2042-12-02T08:00:00Z')).result).toEqual({ sent: 0, failed: 0 })
      expect((await run('2043-01-01T08:00:00Z')).result).toEqual({ sent: 0, failed: 0 })
      const yearLater = await run('2043-12-01T08:00:00Z')
      expect(yearLater.result).toEqual({ sent: 0, failed: 0 })
      expect(yearLater.emails).toEqual(first.emails)

      await $fetch(usersApi.me.locale, { method: 'PUT', body: { locale: 'en' }, headers: { cookie: user.cookie } })
      const newExpiry = await run('2044-12-01T08:00:00Z', [
        { ...member('sub_default_card', user.customerId), default_payment_method: replacement },
      ])
      expect(newExpiry.result).toEqual({ sent: 1, failed: 0 })
      expect(newExpiry.emails.slice(1)).toEqual([
        { to: email, locale: 'en', subject: 'Your payment card expires soon', text: expect.stringContaining('Update payment card: https://billing.stripe.com/p/login/test_link') },
      ])
    })

    it('sends one end notice for an expired free membership', async () => {
      const email = 'free-ended@example.com'
      const staff = await registerUser('End Notice Staff', 'end-notice-staff@example.com')
      const free = await registerUser('Free Member', email)
      await $fetch(subscriptionsApi.admin.membership(free.id), {
        method: 'POST',
        headers: staffHeaders(staff.cookie),
        body: { planKey: 'member', endsAt: '2041-01-17T00:00:00Z' },
      })
      expect(await statusEmails(email, '2041-01-16T08:00:00Z')).toHaveLength(0)
      expect(await statusEmails(email, '2041-01-17T08:00:00Z')).toEqual([
        { to: email, locale: 'en', subject: 'Your membership has ended', text: expect.stringContaining('https://example.test/account/membership') },
      ])
      expect(await statusEmails(email, '2041-01-18T08:00:00Z')).toHaveLength(1)
      expect(await statusEmails(email, '2042-01-17T08:00:00Z')).toHaveLength(1)
    })

    it('grants a free membership that counts as active, then revokes it', async () => {
      const staff = await registerUser('Staff', 'staff@example.com')
      const target = await registerUser('Free Member', 'free@example.com')
      await $fetch(usersApi.me.locale, { method: 'PUT', body: { locale: 'da' }, headers: { cookie: target.cookie } })
      const url = subscriptionsApi.admin.membership(target.id)
      const headers = staffHeaders(staff.cookie)
      expect(await roles(target.cookie)).not.toContain('member')

      const before = await $fetch<{ plans: Array<{ key: string }>, current: unknown }>(url, { headers })
      expect(before.current).toBeNull()
      expect(before.plans.map(plan => plan.key)).toEqual(['member', 'patron', 'secret'])

      await expect($fetch(url, { method: 'POST', headers, body: { planKey: 'nope' } })).rejects.toMatchObject({ statusCode: 400 })
      await expect($fetch(url, { method: 'POST', headers, body: { planKey: 'member', endsAt: '2000-01-01' } })).rejects.toMatchObject({ statusCode: 400 })

      const grantedResponse = await staffFetch(staff.cookie, 'POST', url, { planKey: 'member' })
      expect(grantedResponse.status, await grantedResponse.clone().text()).toBe(201)
      const granted = await grantedResponse.json() as { id: string, source: string, planKey: string }
      expect(granted).toMatchObject({ planKey: 'member', source: 'manual', status: 'active' })
      expect(granted.id).toMatch(/^manual_/)
      expect(await row(granted.id)).toMatchObject({ userId: target.id, planKey: 'member', status: 'active', source: 'manual', priceId: '', endedAt: null })
      expect(await entitled(target.id)).toBe(true)
      expect(await roles(target.cookie)).toContain('member')

      const me = await $fetch<{ activePlan: string | null, subscriptions: Array<{ source: string }> }>(subscriptionsApi.me.subscriptions, { headers: { cookie: target.cookie } })
      expect(me).toMatchObject({ activePlan: 'member', subscriptions: [{ source: 'manual' }] })
      expect(await $fetch(url, { headers })).toMatchObject({ current: { planKey: 'member', source: 'manual', currentPeriodEnd: null } })

      // Granting again replaces the previous grant rather than stacking.
      const replaced = await $fetch<{ id: string }>(url, { method: 'POST', headers, body: { planKey: 'patron', endsAt: new Date(Date.now() + 86400_000).toISOString() } })
      expect((await row(granted.id))?.endedAt).not.toBeNull()
      expect(await row(replaced.id)).toMatchObject({ planKey: 'patron', status: 'active' })
      expect(await welcomeEmails('free@example.com')).toEqual([
        { to: 'free@example.com', locale: 'da', subject: 'Velkommen som medlem!', text: expect.stringContaining('Hej Free Member,') },
      ])

      await expect($fetch(url, { method: 'DELETE', headers: { cookie: target.cookie } })).rejects.toMatchObject({ statusCode: 403 })
      const revoked = await staffFetch(staff.cookie, 'DELETE', url)
      expect(revoked.status).toBe(204)
      expect(await revoked.text()).toBe('')
      expect(await entitled(target.id)).toBe(false)
      expect(await roles(target.cookie)).not.toContain('member')
      expect(await row(replaced.id)).toMatchObject({ status: 'canceled' })
      await expectApiError(staffFetch(staff.cookie, 'DELETE', url), 404, 'not_found')

      // The history lists every row, including the replaced and the revoked grants.
      const history = await $fetch<{ subscriptions: Array<{ id: string, planKey: string | null, source: string, endedAt: string | null }> }>(subscriptionsApi.admin.history(target.id), { headers })
      expect(history.subscriptions.map(item => item.id).sort()).toEqual([granted.id, replaced.id].sort())
      expect(history.subscriptions.every(item => item.source === 'manual' && item.endedAt !== null)).toBe(true)
      await expect($fetch(subscriptionsApi.admin.history(target.id))).rejects.toMatchObject({ statusCode: 401 })
      await expect($fetch(subscriptionsApi.admin.history(target.id), { headers: { cookie: target.cookie } })).rejects.toMatchObject({ statusCode: 403 })
    })

    it('serves the membership and its history', async () => {
      const staff = await registerUser('Staff Old', 'staff-old@example.com')
      const target = await registerUser('Old Paths', 'old-paths@example.com')
      const get = async (path: string) => (await staffFetch(staff.cookie, 'GET', path)).json()
      expect(await get(subscriptionsApi.admin.membership(target.id))).toMatchObject({ current: null })
      expect(await get(subscriptionsApi.admin.history(target.id))).toEqual({ subscriptions: [], activePlan: null })
      // The former `/subscription` and `/subscriptions` paths are gone.
      expect((await staffFetch(staff.cookie, 'POST', `/api/admin/users/${target.id}/subscription`, { planKey: 'member' })).status).not.toBe(201)
    })

    it('does not grant or link over a paid subscription', async () => {
      const staff = await registerUser('Staff Two', 'staff2@example.com')
      const target = await registerUser('Paying', 'paying@example.com')
      await sendSubscription('customer.subscription.created', 'adm-paid', { id: 'sub_adm_paid', customer: target.customerId, priceId: 'price_member_m', lookupKey: 'member_monthly' })
      const headers = staffHeaders(staff.cookie)

      await expect($fetch(subscriptionsApi.admin.membership(target.id), { method: 'POST', headers, body: { planKey: 'patron' } })).rejects.toMatchObject({ statusCode: 409 })
      await expect($fetch(subscriptionsApi.admin.paymentLink(target.id), { method: 'POST', headers, body: { planKey: 'patron' } })).rejects.toMatchObject({ statusCode: 409 })
      await expect($fetch(subscriptionsApi.admin.membership(target.id), { method: 'DELETE', headers })).rejects.toMatchObject({ statusCode: 404 })
    })

    it('creates a Stripe Checkout link for the user, optionally emailing it', async () => {
      const staff = await registerUser('Staff Three', 'staff3@example.com')
      const target = await registerUser('Linked', 'linked@example.com')
      const url = subscriptionsApi.admin.paymentLink(target.id)
      const headers = staffHeaders(staff.cookie)

      await getStripeCalls(true)
      const result = await $fetch<{ url: string, emailed: boolean }>(url, { method: 'POST', headers, body: { planKey: 'patron' } })
      expect(result).toEqual({ url: 'https://checkout.stripe.test/c/cs_test_1', emailed: false })

      const session = (await getStripeCalls()).find(call => call.path === '/v1/checkout/sessions')
      expect(session?.params).toMatchObject({
        'mode': 'subscription',
        'customer': target.customerId,
        'line_items[0][price]': 'price_patron_y',
        'client_reference_id': String(target.id),
        'subscription_data[metadata][userId]': String(target.id),
        'subscription_data[metadata][planKey]': 'patron',
      })

      // Staff can offer plans that the public plan filter hides; unknown ones are rejected.
      expect(await $fetch(url, { method: 'POST', headers: { ...headers, 'x-insider': '1' }, body: { planKey: 'secret', email: true } })).toMatchObject({ emailed: true })
      await expect($fetch(url, { method: 'POST', headers, body: { planKey: 'nope' } })).rejects.toMatchObject({ statusCode: 400 })
      await expect($fetch(url, { method: 'POST', headers, body: {} })).rejects.toMatchObject({ statusCode: 400 })
    })
  })

  describe('admin membership: what staff may confer', () => {
    const headers = (cookie: string, extra: Record<string, string> = {}) => ({ 'cookie': cookie, 'x-staff': '1', 'content-type': 'application/json', ...extra })
    const post = (cookie: string, path: string, body: unknown, extra?: Record<string, string>) =>
      fetch(path, { method: 'POST', headers: headers(cookie, extra), body: JSON.stringify(body) })

    it('refuses a membership or a payment link for oneself (403 forbidden)', async () => {
      const staff = await registerUser('Staff Self', 'staff-self@example.com')
      await expectApiError(post(staff.cookie, subscriptionsApi.admin.membership(staff.id), { planKey: 'member' }), 403, 'forbidden')
      await expectApiError(post(staff.cookie, subscriptionsApi.admin.paymentLink(staff.id), { planKey: 'patron' }), 403, 'forbidden')
      expect((await $fetch<{ has: boolean }>(`/api/test/entitlement?userId=${staff.id}`)).has).toBe(false)
    })

    it('refuses a plan whose roles hold a permission the staff member lacks, until they hold it', async () => {
      const staff = await registerUser('Staff Insider', 'staff-insider@example.com')
      const target = await registerUser('Insider Target', 'insider-target@example.com')
      // `secret` satisfies `insider` (grants `test:insider`), which this staff member does not hold.
      const denied = post(staff.cookie, subscriptionsApi.admin.membership(target.id), { planKey: 'secret' })
      const body = await expectApiError(denied, 403, 'forbidden')
      expect(JSON.stringify(body)).toContain('test:insider')
      await expectApiError(post(staff.cookie, subscriptionsApi.admin.paymentLink(target.id), { planKey: 'secret' }), 403, 'forbidden')
      expect((await $fetch<{ has: boolean }>(`/api/test/entitlement?userId=${target.id}`)).has).toBe(false)

      // `member` satisfies only the `member` role, whose permissions the staff member holds.
      expect((await post(staff.cookie, subscriptionsApi.admin.membership(target.id), { planKey: 'member' })).status).toBe(201)
      // Holding `test:insider`, they may grant `secret` too.
      expect((await post(staff.cookie, subscriptionsApi.admin.membership(target.id), { planKey: 'secret' }, { 'x-insider': '1' })).status).toBe(201)
    })
  })

  describe('entitlements', () => {
    it('answers hasActiveSubscription / getUserSubscription from stored rows', async () => {
      const user = await registerUser('Entitled', 'entitled@example.com')
      const check = (query = '') => $fetch<{ has: boolean, autoImported: boolean, subscriptionId: string | null }>(`/api/test/entitlement?userId=${user.id}${query}`)

      expect(await check()).toMatchObject({ has: false, subscriptionId: null })

      await sendSubscription('customer.subscription.created', 'ent1', { id: 'sub_ent', customer: user.customerId, priceId: 'price_member_m', lookupKey: 'member_monthly', status: 'trialing' })
      expect(await check()).toEqual({ has: true, autoImported: true, subscriptionId: 'sub_ent' })
      expect((await check('&plans=member')).has).toBe(true)
      expect((await check('&plans=patron')).has).toBe(false)
      expect((await check('&statuses=active')).has).toBe(false)
      expect((await check('&statuses=active,trialing')).has).toBe(true)

      await sendSubscription('customer.subscription.updated', 'ent2', { id: 'sub_ent', customer: user.customerId, priceId: 'price_member_m', lookupKey: 'member_monthly', status: 'past_due' })
      expect((await check()).has).toBe(false)
      expect((await check('&statuses=past_due')).has).toBe(true)

      await sendSubscription('customer.subscription.deleted', 'ent3', { id: 'sub_ent', customer: user.customerId, priceId: 'price_member_m', lookupKey: 'member_monthly', status: 'canceled', endedAt: 1710000000 })
      expect((await check('&statuses=past_due,canceled')).has).toBe(false)
    })

    it('admits the members of a plan through the `plan` grant kind', async () => {
      const user = await registerUser('Granted', 'granted@example.com')
      const other = await registerUser('Not granted', 'not-granted@example.com')
      const grants = (list: unknown[], validate = false) => $fetch<{ matches: boolean, members: string[] }>('/api/test/grants', {
        method: 'POST',
        body: { userId: user.id, grants: list, validate },
      })
      const any = { kind: 'plan', plans: '*' }
      const patron = { kind: 'plan', plans: ['patron'] }

      expect(await grants([any])).toMatchObject({ matches: false })
      await sendSubscription('customer.subscription.created', 'grant1', { id: 'sub_grant', customer: user.customerId, priceId: 'price_patron_y', status: 'active' })

      for (const list of [[any], [patron], [{ kind: 'plan', plans: ['member', 'patron'] }]]) {
        const result = await grants(list)
        expect(result.matches, JSON.stringify(list)).toBe(true)
        expect(result.members).toContain(String(user.id))
        expect(result.members).not.toContain(String(other.id))
      }
      const member = await grants([{ kind: 'plan', plans: ['member'] }])
      expect(member.matches).toBe(false)
      expect(member.members).not.toContain(String(user.id))
      // An invalid grant admits nobody.
      expect(await grants([{ kind: 'plan', plans: [] }])).toEqual({ matches: false, members: [] })

      // Plans the app has not configured are refused when the list is stored.
      await expect(grants([patron], true)).resolves.toMatchObject({ matches: true })
      await expectApiError(grants([{ kind: 'plan', plans: ['gold'] }], true), 400)

      await sendSubscription('customer.subscription.deleted', 'grant2', { id: 'sub_grant', customer: user.customerId, priceId: 'price_patron_y', status: 'canceled', endedAt: 1710000000 })
      const ended = await grants([any])
      expect(ended.matches).toBe(false)
      expect(ended.members).not.toContain(String(user.id))
    })
  })

  describe('API tokens', () => {
    const createToken = async (cookie: string, scopes: string[]) => {
      const response = await fetch(authApi.me.tokens, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ name: 'test', scopes }),
      })
      expect(response.status, await response.clone().text()).toBe(201)
      return (await response.json() as { token: string }).token
    }
    const bearer = (token: string) => ({ authorization: `Bearer ${token}` })

    it('reads the subscription with the scope, and never opens the billing portal', async () => {
      const user = await registerUser('Token', 'token@example.com')
      const read = await createToken(user.cookie, ['subscriptions:read'])
      expect((await fetch(subscriptionsApi.me.subscriptions, { headers: bearer(read) })).status).toBe(200)
      // A token given only `profile:read` may not read subscriptions.
      const other = await createToken(user.cookie, ['profile:read'])
      await expectApiError(apiClient({ bearer: other }).json('GET', subscriptionsApi.me.subscriptions), 403, 'insufficient_scope')

      // The billing portal is session-only: no token can use it, whatever it may do (a plain user cannot mint `*`).
      const full = await createToken(user.cookie, ['subscriptions:read', 'profile:read', 'profile:write'])
      await expectApiError(apiClient({ bearer: full }).json('POST', subscriptionsApi.me.portal, {}), 403, 'session_required')
      // So is the checkout (billing).
      await expectApiError(apiClient({ bearer: full }).json('POST', subscriptionsApi.me.checkout, { planKey: 'patron' }), 403, 'session_required')
    })
  })
  describe('MCP tools', () => {
    async function mcpRpc(cookie: string | undefined, method: string, params: Record<string, unknown> = {}) {
      const response = await fetch('/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'accept': 'application/json, text/event-stream', ...(cookie ? { cookie } : {}) },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      })
      const text = await response.text()
      const payload = text.trimStart().startsWith('{') ? text : text.split('\n').find(line => line.startsWith('data:'))?.slice(5) ?? '{}'
      return JSON.parse(payload) as { result?: { tools?: Array<{ name: string }> }, error?: unknown }
    }

    it('lists only the caller\'s own subscriptions, without Stripe price ids', async () => {
      expect((await mcpRpc(undefined, 'tools/list')).result?.tools ?? []).toEqual([])

      const ada = await registerUser('McpAda', 'mcp-sub-ada@example.com')
      const bo = await registerUser('McpBo', 'mcp-sub-bo@example.com')
      await sendSubscription('customer.subscription.created', 'mcp1', { id: 'sub_mcp_ada', customer: ada.customerId, priceId: 'price_member_m', lookupKey: 'member_monthly' })
      await sendSubscription('customer.subscription.created', 'mcp2', { id: 'sub_mcp_bo', customer: bo.customerId, priceId: 'price_patron_y' })

      expect((await mcpRpc(ada.cookie, 'tools/list')).result?.tools?.map(tool => tool.name)).toContain('my-subscriptions')
      const body = JSON.stringify(await mcpRpc(ada.cookie, 'tools/call', { name: 'my-subscriptions', arguments: {} }))
      expect(body).toContain('sub_mcp_ada')
      expect(body).toContain('member')
      expect(body).not.toContain('sub_mcp_bo')
      expect(body).not.toContain('price_member_m')
    })
  })

  describe('pages', () => {
    it('renders the checkout canceled page as an empty state with one way back', async () => {
      const html = await $fetch<string>('/account/membership/cancel')
      expect(html).toContain('Checkout canceled')
      expect(html).toContain('Back to membership')
      // The page renders its own heading (one h1) with a breadcrumb back to the membership page.
      expect(html.match(/<h1/g)).toHaveLength(1)
      expect(html).toContain('Membership')
    }, 120_000)

    it('renders the membership page with its own single heading', async () => {
      const html = await $fetch<string>('/account/membership')
      expect(html.match(/<h1/g)).toHaveLength(1)
      expect(html).toContain('Member')
    }, 120_000)
  })
})
