// Test-only: replaces the global `fetch` for api.twilio.com, so no request leaves the process. Every call is recorded
// (`GET /api/test/calls`). Accepts the fixture's credentials; a recipient starting with `+4599` is refused by the
// number `+4520000001` (a provider error, for failover).

export type FakeTwilioCall = { url: string, method: string, account: string, token: string, form: Record<string, string> }

const state = (globalThis as { __smsTwilio?: { calls: FakeTwilioCall[], count: number } }).__smsTwilio ??= { calls: [], count: 0 }
const TOKENS: Record<string, string> = { ACtest: 'test-auth-token', ACbackup: 'backup-auth-token' }

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

export default defineNitroPlugin(() => {
  const original = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    if (!url.startsWith('https://api.twilio.com/')) return original(input, init)
    const [account, token] = atob(String(new Headers(init?.headers).get('authorization') ?? '').replace(/^Basic /, '')).split(':')
    const form = Object.fromEntries(new URLSearchParams(typeof init?.body === 'string' ? init.body : ''))
    state.calls.push({ url, method: init?.method ?? 'GET', account: account ?? '', token: token ?? '', form })
    if (!account || TOKENS[account] !== token) return json(401, { code: 20003, message: 'Authenticate' })
    if (url.includes('/Messages/')) return json(200, { price: '-0.00750', price_unit: 'usd' })
    if (!url.endsWith('/Messages.json')) return json(200, { sid: account })
    if (form.From === '+4520000001' && form.To?.startsWith('+4599')) return json(500, { code: 30001, message: 'Queue overflow' })
    return json(201, { sid: `SM${String(++state.count).padStart(6, '0')}` })
  }) as typeof fetch
})
