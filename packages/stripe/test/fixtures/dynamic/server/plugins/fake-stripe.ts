// Test-only: replaces the global `fetch` before Stripe's (fetch based) HTTP client is created, so no request ever
// leaves the process. Calls are recorded with the API key they were made with, served from `/api/test/stripe-calls`.
export type FakeStripeCall = { method: string, path: string, key: string }

const calls: FakeStripeCall[] = []
let customerCounter = 0

const json = (body: unknown) => new Response(JSON.stringify(body), {
  status: 200,
  headers: { 'content-type': 'application/json', 'request-id': 'req_fake' },
})

export const getFakeStripeCalls = () => calls

export default defineNitroPlugin(() => {
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    if (url.hostname !== 'api.stripe.com') return realFetch(input, init)

    const headers = new Headers(init?.headers)
    const call = { method: (init?.method ?? 'GET').toUpperCase(), path: url.pathname, key: (headers.get('authorization') ?? '').replace(/^Bearer /, '') }
    calls.push(call)
    if (call.path === '/v1/customers/search') return json({ object: 'search_result', has_more: false, data: [] })
    if (call.method === 'POST' && call.path === '/v1/customers') return json({ id: `cus_${call.key.replace('sk_test_', '')}_${++customerCounter}`, object: 'customer' })
    return json({ error: { type: 'invalid_request_error', message: `Unhandled fake Stripe call: ${call.method} ${call.path}` } })
  }) as typeof fetch
})
