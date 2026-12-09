import { fileURLToPath } from 'node:url'
import { rm } from 'node:fs/promises'
import { afterAll, describe, it, expect } from 'vitest'
import { $fetch, fetch, setup } from '@nuxt/test-utils/e2e'
import { eventId, makeEvent, sign } from './helpers'

// Dynamic Stripe accounts: the fixture's resolver knows `acme` and `globex` and picks the request's account from the
// `x-tenant` header. A payment stays bound to the account it was created in.
type Row = { id: string, status: string, accountId: string | null, checkoutSessionId: string | null }
type StripeCall = { method: string, path: string, key: string }

const rows = () => $fetch<Row[]>('/api/test/payments')
const stripeCalls = () => $fetch<StripeCall[]>('/api/test/stripe-calls')
const keysOf = async (method: string, path: string) => (await stripeCalls()).filter(call => call.method === method && call.path === path).map(call => call.key)

async function webhook(account: string, type: string, object: Record<string, unknown>) {
  const payload = JSON.stringify(makeEvent(eventId(`${account}_${type}_${object.id}`), type, object))
  const response = await fetch(`/api/stripe/webhook/${account}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': sign(payload, `whsec_${account}`) },
    body: payload,
  })
  expect(response.status, await response.clone().text()).toBe(200)
}

describe('payments (dynamic Stripe accounts)', async () => {
  const rootDir = fileURLToPath(new URL('./fixtures/dynamic', import.meta.url))
  const dataDir = fileURLToPath(new URL('./fixtures/dynamic/.data', import.meta.url))
  await rm(dataDir, { recursive: true, force: true })
  afterAll(() => rm(dataDir, { recursive: true, force: true }))

  await setup({ rootDir, dev: true, serverStartTimeout: 180_000, setupTimeout: 240_000 })

  it('creates, resumes, settles and refunds a payment in the account it was created in', async () => {
    const register = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Ada', email: 'ada@example.com', password: 'supersecret123' }),
    })
    expect(register.status, await register.clone().text()).toBe(201)
    const cookie = register.headers.get('set-cookie')!

    const { payment } = await $fetch<{ payment: { id: string } }>('/api/test/pay', {
      method: 'POST',
      headers: { cookie, 'x-tenant': 'acme' },
      body: { items: [{ name: 'Ticket', amount: 15000, currency: 'DKK' }] },
    })
    const created = (await rows()).find(row => row.id === payment.id)!
    expect(created).toMatchObject({ status: 'pending', accountId: 'acme' })
    expect(await keysOf('POST', '/v1/customers')).toEqual(['sk_test_acme'])
    expect(await keysOf('POST', '/v1/checkout/sessions')).toEqual(['sk_test_acme'])

    // Resumed from another tenant's site: the expired session is rebuilt in the payment's own account.
    await $fetch('/api/test/expire-session', { method: 'POST', body: { id: created.checkoutSessionId } })
    const resumed = await fetch(`/api/payments/me/${payment.id}/resume`, { method: 'POST', headers: { cookie, 'x-tenant': 'globex' } })
    expect(resumed.status, await resumed.clone().text()).toBe(200)
    expect(await keysOf('POST', '/v1/checkout/sessions')).toEqual(['sk_test_acme', 'sk_test_acme'])
    const session = (await rows()).find(row => row.id === payment.id)!.checkoutSessionId
    expect(session).not.toBe(created.checkoutSessionId)

    // An event about the session from another account changes nothing; the payment's own account settles it.
    await webhook('globex', 'checkout.session.completed', { id: session, payment_status: 'paid', payment_intent: 'pi_ada' })
    expect((await rows()).find(row => row.id === payment.id)!.status).toBe('pending')
    await webhook('acme', 'checkout.session.completed', { id: session, payment_status: 'paid', payment_intent: 'pi_ada' })
    expect((await rows()).find(row => row.id === payment.id)!.status).toBe('paid')

    // No request, so no request account: the refund goes to the stored account.
    await $fetch('/api/test/refund', { method: 'POST', body: { id: payment.id } })
    expect(await keysOf('POST', '/v1/refunds')).toEqual(['sk_test_acme'])
  })

  it('answers 404 when the request has no Stripe account', async () => {
    const register = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Bo', email: 'bo@example.com', password: 'supersecret123' }),
    })
    const cookie = register.headers.get('set-cookie')!
    const response = await fetch('/api/test/pay', {
      method: 'POST',
      headers: { 'cookie': cookie, 'content-type': 'application/json', 'x-tenant': 'initech' },
      body: JSON.stringify({ items: [{ name: 'Ticket', amount: 15000, currency: 'DKK' }] }),
    })
    expect(response.status).toBe(404)
  })
})
