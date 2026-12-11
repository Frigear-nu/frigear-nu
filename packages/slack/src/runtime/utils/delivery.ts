/** The storage the module keeps its state in: a subset of unstorage's `Storage` (`useStorage('slack')`). */
export type SlackStorage = {
  getItem: (key: string) => Promise<unknown>
  setItem: (key: string, value: unknown, options?: { ttl?: number }) => Promise<void>
  removeItem: (key: string) => Promise<void>
  getKeys: (base?: string) => Promise<string[]>
}

/** How long a delivered event id is remembered: Slack retries within minutes. */
export const SLACK_DEDUPE_TTL_SECONDS = 60 * 60

/** The team and event id of an Events API body, or `null` for other payloads (commands, interactivity). */
export function slackEventIdentity(rawBody: string, contentType: string | null | undefined): { teamId: string, eventId: string } | null {
  if (!contentType?.includes('application/json')) return null
  try {
    const body = JSON.parse(rawBody) as { type?: unknown, event_id?: unknown, team_id?: unknown, enterprise_id?: unknown }
    if (body.type !== 'event_callback' || typeof body.event_id !== 'string') return null
    const teamId = typeof body.team_id === 'string' ? body.team_id : typeof body.enterprise_id === 'string' ? body.enterprise_id : '-'
    return { teamId, eventId: body.event_id }
  }
  catch {
    return null
  }
}

/** The storage key of a delivered event: event ids are unique per workspace. */
export const slackDedupeKey = (identity: { teamId: string, eventId: string }) => `events:${identity.teamId}:${identity.eventId}`

/**
 * Whether a delivery is a retry of an event this app already took, and remembers the event when it is not. Only
 * requests with `x-slack-retry-num` are checked against what is stored; every verified event is stored, with a time so
 * drivers without TTL forget it too. Call it only for requests whose signature is verified.
 */
export async function isSlackDuplicate(
  storage: SlackStorage,
  identity: { teamId: string, eventId: string },
  retryNum: string | null | undefined,
  now = Date.now(),
): Promise<boolean> {
  const key = slackDedupeKey(identity)
  if (retryNum) {
    const seen = await storage.getItem(key)
    if (typeof seen === 'number' && now - seen < SLACK_DEDUPE_TTL_SECONDS * 1000) return true
  }
  await storage.setItem(key, now, { ttl: SLACK_DEDUPE_TTL_SECONDS })
  return false
}

type WaitUntil = (promise: Promise<unknown>) => void
type EventLike = { waitUntil?: unknown, context?: unknown }

/**
 * Where work that outlives the response goes: Cloudflare's `waitUntil` on Workers, Nitro's `event.waitUntil`
 * elsewhere, else `null` (the caller awaits the work before answering).
 */
export function pickSlackWaitUntil(event: EventLike): WaitUntil | null {
  const context = (event.context as { cloudflare?: { context?: { waitUntil?: unknown } } } | undefined)?.cloudflare?.context
  if (context && typeof context.waitUntil === 'function') {
    const waitUntil = context.waitUntil as WaitUntil
    return promise => waitUntil.call(context, promise)
  }
  if (typeof event.waitUntil === 'function') {
    const waitUntil = event.waitUntil as WaitUntil
    return promise => waitUntil.call(event, promise)
  }
  return null
}

/**
 * An execution context for slack-edge's `app.run`: lazy handlers go to `waitUntil`, with their errors logged. Without
 * one, they are collected and `settle()` awaits them (call it before answering).
 */
export function createSlackExecutionContext(event: EventLike): { waitUntil: WaitUntil, settle: () => Promise<void> } {
  const target = pickSlackWaitUntil(event)
  const pending: Promise<unknown>[] = []
  const logged = (promise: Promise<unknown>) => promise.catch((error: unknown) => console.error('[@frigear-nu/slack] Work after the ack failed:', error))
  return {
    waitUntil(promise) {
      const work = logged(promise)
      if (target) target(work)
      else pending.push(work)
    },
    async settle() {
      await Promise.all(pending)
    },
  }
}
