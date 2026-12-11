import type { SlackStorage } from '../../src/runtime/utils/delivery'

/** An in-memory `SlackStorage`, like unstorage's memory driver. */
export function memoryStorage(): SlackStorage & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>()
  return {
    data,
    getItem: async key => data.get(key) ?? null,
    setItem: async (key, value) => {
      data.set(key, value)
    },
    removeItem: async (key) => {
      data.delete(key)
    },
    getKeys: async base => [...data.keys()].filter(key => !base || key.startsWith(base)),
  }
}

export type FetchCall = { url: string, method: string, body: string, headers: Headers }

/** A `fetch` stub answering Slack Web API calls with `answers[method]` (default `{ ok: true }`), recording every call. */
export function fakeFetch(answers: Record<string, unknown> = {}) {
  const calls: FetchCall[] = []
  const fn = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : null
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const body = request ? await request.clone().text() : typeof init?.body === 'string' ? init.body : init?.body instanceof URLSearchParams ? init.body.toString() : ''
    calls.push({ url, method: request?.method ?? init?.method ?? 'GET', body, headers: new Headers(request?.headers ?? init?.headers) })
    const method = new URL(url).pathname.replace(/^\/api\//, '')
    const answer = method in answers ? answers[method] : { ok: true }
    if (new URL(url).hostname === 'hooks.slack.com') return new Response('ok', { status: 200 })
    return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json', 'x-oauth-scopes': 'chat:write,commands' } })
  }
  return { fn: fn as typeof fetch, calls }
}

/** The parameters of a recorded Web API call (JSON or form encoded). */
export function callParams(call: FetchCall): Record<string, unknown> {
  if (call.headers.get('content-type')?.includes('json')) return JSON.parse(call.body) as Record<string, unknown>
  // Form-encoded calls carry objects (`view`, `blocks`) as JSON strings.
  return Object.fromEntries([...new URLSearchParams(call.body)].map(([key, value]) => {
    if (!/^[[{]/.test(value)) return [key, value]
    try {
      return [key, JSON.parse(value) as unknown]
    }
    catch {
      return [key, value]
    }
  }))
}
