// Fakes Slack for the e2e suite: answers the Web API (`slack.com/api/*`) and response URLs (`hooks.slack.com`) and
// records every call for `/api/test/slack-calls`. slack-edge always calls the real hosts, so fetch is intercepted.
export type SlackCall = { url: string, method: string, params: Record<string, unknown> }

const calls: SlackCall[] = []
export const slackCalls = () => calls

const answers: Record<string, Record<string, unknown>> = {
  'auth.test': { ok: true, team_id: 'T0000TEST', user_id: 'U0000BOT', bot_id: 'B0000BOT' },
  'conversations.open': { ok: true, channel: { id: 'D0000TEST' } },
  'chat.postMessage': { ok: true, channel: 'D0000TEST', ts: '1.000100' },
  'users.info': { ok: true, user: { id: 'U0000TEST', team_id: 'T0000TEST', name: 'test', is_email_confirmed: true, profile: { email: 'slack@example.com' } } },
}

async function readParams(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text()
  if (request.headers.get('content-type')?.includes('json')) return text ? JSON.parse(text) as Record<string, unknown> : {}
  return Object.fromEntries([...new URLSearchParams(text)].map(([key, value]) => {
    try {
      return [key, /^[[{]/.test(value) ? JSON.parse(value) as unknown : value]
    }
    catch {
      return [key, value]
    }
  }))
}

export default defineNitroPlugin(() => {
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    if (url.hostname !== 'slack.com' && url.hostname !== 'hooks.slack.com') return realFetch(input, init)
    calls.push({ url: request.url, method: url.pathname.replace(/^\/api\//, ''), params: await readParams(request) })
    if (url.hostname === 'hooks.slack.com') return new Response('ok')
    const answer = answers[url.pathname.replace(/^\/api\//, '')] ?? { ok: true }
    return new Response(JSON.stringify(answer), { headers: { 'content-type': 'application/json' } })
  }) as typeof fetch
})
