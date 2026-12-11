import { hmacSha256Hex } from '@frigear-nu/module-kit/crypto'

// Test helpers for apps and modules with Slack handlers: realistic, signed requests for the events route.
//
//   const response = await fetch('/api/slack/events', await fakeSlackCommand({ command: '/ping', text: 'hi' }, secret))

/** What `fetch` takes: a signed POST. */
export type SlackFakeRequest = { method: 'POST', headers: Record<string, string>, body: string }

/** Slack's signature headers for a body: `x-slack-signature` (`v0=` + HMAC-SHA-256) and `x-slack-request-timestamp`. */
export async function signSlackRequest(body: string, secret: string, timestamp = Math.floor(Date.now() / 1000)): Promise<Record<string, string>> {
  const signature = await hmacSha256Hex(secret, `v0:${timestamp}:${body}`)
  return { 'x-slack-signature': `v0=${signature}`, 'x-slack-request-timestamp': String(timestamp) }
}

async function signed(body: string, contentType: string, secret: string, options: { timestamp?: number, headers?: Record<string, string> } = {}): Promise<SlackFakeRequest> {
  return {
    method: 'POST',
    headers: { 'content-type': contentType, ...await signSlackRequest(body, secret, options.timestamp), ...options.headers },
    body,
  }
}

export type FakeSlackCommandInput = {
  command: string
  text?: string
  userId?: string
  userName?: string
  teamId?: string
  teamDomain?: string
  enterpriseId?: string
  channelId?: string
  channelName?: string
  /** Defaults to a `https://hooks.slack.com/commands/...` URL. */
  responseUrl?: string
  triggerId?: string
}

/** A signed slash command, form encoded as Slack sends it. */
export async function fakeSlackCommand(input: FakeSlackCommandInput, secret: string, options?: { timestamp?: number, headers?: Record<string, string> }): Promise<SlackFakeRequest> {
  const teamId = input.teamId ?? 'T0000TEST'
  const params = new URLSearchParams({
    token: 'deprecated',
    team_id: teamId,
    team_domain: input.teamDomain ?? 'test',
    ...(input.enterpriseId ? { enterprise_id: input.enterpriseId } : {}),
    channel_id: input.channelId ?? 'C0000TEST',
    channel_name: input.channelName ?? 'general',
    user_id: input.userId ?? 'U0000TEST',
    user_name: input.userName ?? 'test',
    command: input.command,
    text: input.text ?? '',
    api_app_id: 'A0000TEST',
    is_enterprise_install: 'false',
    response_url: input.responseUrl ?? `https://hooks.slack.com/commands/${teamId}/1/test`,
    trigger_id: input.triggerId ?? '1.1.test',
  })
  return signed(params.toString(), 'application/x-www-form-urlencoded', secret, options)
}

export type FakeSlackEventInput = {
  teamId?: string
  enterpriseId?: string
  eventId?: string
  userId?: string
  /** Fields of the inner `event`, on top of `type` and `user`. */
  event?: Record<string, unknown>
}

/** A signed Events API callback (`event_callback`) of `type`. */
export async function fakeSlackEvent(type: string, input: FakeSlackEventInput, secret: string, options?: { timestamp?: number, headers?: Record<string, string> }): Promise<SlackFakeRequest> {
  const now = Math.floor(Date.now() / 1000)
  const body = JSON.stringify({
    token: 'deprecated',
    team_id: input.teamId ?? 'T0000TEST',
    ...(input.enterpriseId ? { enterprise_id: input.enterpriseId } : {}),
    api_app_id: 'A0000TEST',
    type: 'event_callback',
    event_id: input.eventId ?? `Ev${now}${Math.floor(Math.random() * 1e6)}`,
    event_time: now,
    authorizations: [{ team_id: input.teamId ?? 'T0000TEST', user_id: 'U0000BOT', is_bot: true, is_enterprise_install: false }],
    event: { type, user: input.userId ?? 'U0000TEST', event_ts: `${now}.000100`, ...input.event },
  })
  return signed(body, 'application/json', secret, options)
}

export type FakeSlackActionInput = {
  actionId: string
  value?: string
  blockId?: string
  userId?: string
  teamId?: string
  channelId?: string
  /** Defaults to a `https://hooks.slack.com/actions/...` URL; `null` for none (App Home and modals). */
  responseUrl?: string | null
  triggerId?: string
}

/** A signed `block_actions` payload for a button, form encoded (`payload=`) as Slack sends it. */
export async function fakeSlackAction(input: FakeSlackActionInput, secret: string, options?: { timestamp?: number, headers?: Record<string, string> }): Promise<SlackFakeRequest> {
  const teamId = input.teamId ?? 'T0000TEST'
  const userId = input.userId ?? 'U0000TEST'
  const payload = {
    type: 'block_actions',
    team: { id: teamId, domain: 'test' },
    user: { id: userId, username: 'test', team_id: teamId },
    api_app_id: 'A0000TEST',
    token: 'deprecated',
    trigger_id: input.triggerId ?? '1.1.test',
    ...(input.channelId ? { channel: { id: input.channelId, name: 'general' } } : {}),
    ...(input.responseUrl === null ? {} : { response_url: input.responseUrl ?? `https://hooks.slack.com/actions/${teamId}/1/test` }),
    container: { type: 'message', message_ts: '1.000100', channel_id: input.channelId ?? 'C0000TEST', is_ephemeral: false },
    actions: [{
      type: 'button',
      action_id: input.actionId,
      block_id: input.blockId ?? 'block',
      text: { type: 'plain_text', text: 'Button' },
      ...(input.value !== undefined ? { value: input.value } : {}),
      action_ts: `${Math.floor(Date.now() / 1000)}.000200`,
    }],
  }
  return signed(new URLSearchParams({ payload: JSON.stringify(payload) }).toString(), 'application/x-www-form-urlencoded', secret, options)
}

export type FakeSlackOptionsInput = {
  actionId: string
  /** What the user typed in the select. Defaults to `''`. */
  value?: string
  blockId?: string
  userId?: string
  teamId?: string
}

/** A signed `block_suggestion` payload (an external select asking for its options), form encoded as Slack sends it. */
export async function fakeSlackOptions(input: FakeSlackOptionsInput, secret: string, options?: { timestamp?: number, headers?: Record<string, string> }): Promise<SlackFakeRequest> {
  const teamId = input.teamId ?? 'T0000TEST'
  const userId = input.userId ?? 'U0000TEST'
  const payload = {
    type: 'block_suggestion',
    team: { id: teamId, domain: 'test' },
    user: { id: userId, name: 'test', team_id: teamId },
    api_app_id: 'A0000TEST',
    token: 'deprecated',
    action_id: input.actionId,
    block_id: input.blockId ?? 'block',
    value: input.value ?? '',
    container: { type: 'message', message_ts: '1.000100', channel_id: 'C0000TEST', is_ephemeral: false },
  }
  return signed(new URLSearchParams({ payload: JSON.stringify(payload) }).toString(), 'application/x-www-form-urlencoded', secret, options)
}
