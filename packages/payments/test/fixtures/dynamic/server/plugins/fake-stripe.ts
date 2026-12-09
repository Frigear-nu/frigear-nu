// Test-only: replaces the global `fetch` before Stripe's (fetch based) HTTP client is created, so no request ever
// leaves the process. Calls are recorded with the API key they were made with, served from `/api/test/stripe-calls`.
export type FakeStripeCall = { method: string, path: string, key: string }

const calls: FakeStripeCall[] = []
let counter = 0

const json = (body: unknown) => new Response(JSON.stringify(body), {
  status: 200,
  headers: { 'content-type': 'application/json', 'request-id': 'req_fake' },
})

// Sessions the fake knows about, so `retrieve` can report open/expired.
export const fakeSessions = new Map<string, { status: 'open' | 'expired', url: string, success_url: string, cancel_url: string }>()

function respond(call: FakeStripeCall, params: Record<string, string>): Response {
  const { method, path } = call
  if (path === '/v1/customers/search') return json({ object: 'search_result', has_more: false, data: [] })
  if (method === 'POST' && path === '/v1/customers') return json({ id: `cus_${call.key.replace('sk_test_', '')}_${++counter}`, object: 'customer' })
  if (method === 'POST' && path === '/v1/checkout/sessions') {
    const id = `cs_test_${call.key.replace('sk_test_', '')}_${++counter}`
    const url = `https://checkout.stripe.test/c/${id}`
    fakeSessions.set(id, { status: 'open', url, success_url: params.success_url!, cancel_url: params.cancel_url! })
    return json({ id, object: 'checkout.session', url, status: 'open' })
  }
  const retrieve = path.match(/^\/v1\/checkout\/sessions\/(.+)$/)
  if (method === 'GET' && retrieve) {
    const session = fakeSessions.get(retrieve[1]!)
    return json({ id: retrieve[1], object: 'checkout.session', status: session?.status ?? 'expired', url: session?.status === 'open' ? session.url : null, success_url: session?.success_url, cancel_url: session?.cancel_url })
  }
  if (method === 'POST' && path === '/v1/refunds') return json({ id: 're_1', object: 'refund', status: 'succeeded' })
  return json({ error: { type: 'invalid_request_error', message: `Unhandled fake Stripe call: ${method} ${path}` } })
}

export const getFakeStripeCalls = () => calls

export default defineNitroPlugin(() => {
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    if (url.hostname !== 'api.stripe.com') return realFetch(input, init)

    const params: Record<string, string> = Object.fromEntries(url.searchParams)
    if (typeof init?.body === 'string') Object.assign(params, Object.fromEntries(new URLSearchParams(init.body)))
    const key = (new Headers(init?.headers).get('authorization') ?? '').replace(/^Bearer /, '')
    const call = { method: (init?.method ?? 'GET').toUpperCase(), path: url.pathname, key }
    calls.push(call)
    return respond(call, params)
  }) as typeof fetch
})
