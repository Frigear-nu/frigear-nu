import { fileURLToPath } from 'node:url'
import { rm } from 'node:fs/promises'
import { afterAll, describe, it, expect } from 'vitest'
import { $fetch, fetch, setup } from '@nuxt/test-utils/e2e'
import { eventId, makeEvent, postWebhook } from './helpers'

// `stripe.settings.accounts: 'dynamic'`: the fixture's resolver (`server/stripe/accounts.ts`) knows the accounts
// `acme`, `globex` and `nohook` (no webhook secret), and picks the request's account from the `x-tenant` header.
const rootDir = fileURLToPath(new URL('./fixtures/dynamic', import.meta.url))
const dataDir = fileURLToPath(new URL('./fixtures/dynamic/.data', import.meta.url))
await rm(dataDir, { recursive: true, force: true })
afterAll(() => rm(dataDir, { recursive: true, force: true }))

await setup({ rootDir, dev: true, serverStartTimeout: 180_000, setupTimeout: 240_000 })

type Call = { type: string, id: string, account: string, userId: number | null }
type StripeCall = { method: string, path: string, key: string }
const calls = async (id: string) => (await $fetch<Call[]>('/api/test/calls')).filter(call => call.id === id)
const tenant = (name: string) => ({ 'x-tenant': name })

describe('stripe (dynamic accounts)', () => {
  it('resolves the account per request', async () => {
    expect(await $fetch('/api/stripe/publishable-key', { headers: tenant('acme') })).toEqual({ publishableKey: 'pk_test_acme' })
    expect(await $fetch('/api/stripe/publishable-key', { headers: tenant('globex') })).toEqual({ publishableKey: 'pk_test_globex' })
    expect((await fetch('/api/stripe/publishable-key', { headers: tenant('initech') })).status).toBe(404)
    expect((await fetch('/api/stripe/publishable-key')).status).toBe(404)
  })

  it('has no single client: useStripe() answers 501', async () => {
    expect((await fetch('/api/test/use-stripe')).status).toBe(501)
  })

  it('lists the resolver\'s accounts for background work', async () => {
    expect(await $fetch('/api/test/accounts')).toEqual({ mode: 'dynamic', ids: ['acme', 'globex', 'nohook'] })
  })

  it('verifies a webhook with the secret of the account in its URL', async () => {
    const event = makeEvent(eventId('acme'), 'customer.created')
    const response = await postWebhook(event, { path: '/api/stripe/webhook/acme', secret: 'whsec_acme' })
    expect(response.status, await response.clone().text()).toBe(200)
    expect(await calls(event.id)).toEqual([{ type: 'customer.created', id: event.id, account: 'acme', userId: null }])
  })

  it('rejects a webhook signed with another account\'s secret', async () => {
    const event = makeEvent(eventId('wrong'), 'customer.created')
    const response = await postWebhook(event, { path: '/api/stripe/webhook/acme', secret: 'whsec_globex' })
    expect(response.status).toBe(400)
    expect(await calls(event.id)).toEqual([])
  })

  it('answers 404 for an unknown account and 501 for an account without a webhook secret', async () => {
    const unknown = await postWebhook(makeEvent(eventId('unknown'), 'customer.created'), { path: '/api/stripe/webhook/initech', secret: 'whsec_acme' })
    expect(unknown.status).toBe(404)
    const nohook = await postWebhook(makeEvent(eventId('nohook'), 'customer.created'), { path: '/api/stripe/webhook/nohook', secret: 'whsec_acme' })
    expect(nohook.status).toBe(501)
  })

  it('resolves the account from the request on the plain webhook path', async () => {
    const event = makeEvent(eventId('plain'), 'customer.created')
    const response = await postWebhook(event, { secret: 'whsec_globex', headers: tenant('globex') })
    expect(response.status, await response.clone().text()).toBe(200)
    expect((await calls(event.id)).map(call => call.account)).toEqual(['globex'])
  })

  it('deduplicates event ids per account', async () => {
    const event = makeEvent(eventId('dup'), 'customer.created')
    const first = await postWebhook(event, { path: '/api/stripe/webhook/acme', secret: 'whsec_acme' })
    const again = await postWebhook(event, { path: '/api/stripe/webhook/acme', secret: 'whsec_acme' })
    const other = await postWebhook(event, { path: '/api/stripe/webhook/globex', secret: 'whsec_globex' })
    expect(first.status).toBe(200)
    expect(await again.json()).toMatchObject({ received: true, duplicate: true })
    expect(await other.json()).toEqual({ received: true })
    expect((await calls(event.id)).map(call => call.account)).toEqual(['acme', 'globex'])
  })

  it('keeps a Stripe customer per account in stripe_customers and resolves webhook users per account', async () => {
    const register = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Ada Lovelace', email: 'ada@example.com', password: 'supersecret123' }),
    })
    expect(register.status, await register.clone().text()).toBe(201)

    type Customer = { userId: number, customerId: string, account: string, ownerId: number | null }
    const ensure = (name: string) => $fetch<Customer>('/api/test/customer', { method: 'POST', headers: tenant(name), body: { email: 'ada@example.com' } })
    const acme = await ensure('acme')
    expect(acme).toMatchObject({ account: 'acme', ownerId: acme.userId })
    expect(acme.customerId).toMatch(/^cus_acme_/)
    // Stored: the second call does not ask Stripe again.
    expect(await ensure('acme')).toEqual(acme)
    const globex = await ensure('globex')
    expect(globex.customerId).toMatch(/^cus_globex_/)

    // Every Stripe call used the key of its own account.
    const stripeCalls = await $fetch<StripeCall[]>('/api/test/stripe-calls')
    expect(stripeCalls.filter(call => call.path === '/v1/customers').map(call => call.key)).toEqual(['sk_test_acme', 'sk_test_globex'])

    const rows = await $fetch<Array<{ accountId: string, userId: number, customerId: string }>>('/api/test/customers')
    expect(rows.map(({ accountId, userId, customerId }) => ({ accountId, userId, customerId })).sort((a, b) => a.accountId.localeCompare(b.accountId))).toEqual([
      { accountId: 'acme', userId: acme.userId, customerId: acme.customerId },
      { accountId: 'globex', userId: acme.userId, customerId: globex.customerId },
    ])

    // The customer belongs to acme: an event about it from globex has no local user.
    const fromAcme = makeEvent(eventId('cust-acme'), 'customer.updated', { customer: acme.customerId })
    expect((await postWebhook(fromAcme, { path: '/api/stripe/webhook/acme', secret: 'whsec_acme' })).status).toBe(200)
    const fromGlobex = makeEvent(eventId('cust-globex'), 'customer.updated', { customer: acme.customerId })
    expect((await postWebhook(fromGlobex, { path: '/api/stripe/webhook/globex', secret: 'whsec_globex' })).status).toBe(200)
    expect((await calls(fromAcme.id)).map(call => call.userId)).toEqual([acme.userId])
    expect((await calls(fromGlobex.id)).map(call => call.userId)).toEqual([null])
  })
})
