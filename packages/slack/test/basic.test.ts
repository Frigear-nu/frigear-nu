import { fileURLToPath } from 'node:url'
import { rm } from 'node:fs/promises'
import { afterAll, describe, expect, it } from 'vitest'
import { $fetch, fetch, setup, url } from '@nuxt/test-utils/e2e'
import { fakeSlackAction, fakeSlackCommand, fakeSlackEvent, fakeSlackOptions } from '../src/runtime/testing'

// The one e2e fixture: a bot-token workspace with Auth and a database (linking on), Slack faked by a Nitro plugin.
const SECRET = 'test-signing-secret'
const rootDir = fileURLToPath(new URL('./fixtures/basic', import.meta.url))
const dataDir = fileURLToPath(new URL('./fixtures/basic/.data', import.meta.url))
await rm(dataDir, { recursive: true, force: true })
afterAll(() => rm(dataDir, { recursive: true, force: true }))

await setup({
  rootDir,
  // Dev mode lets NuxtHub apply the committed sqlite migrations on startup.
  dev: true, serverStartTimeout: 180_000, setupTimeout: 240_000,
})

type SlackCall = { url: string, method: string, params: Record<string, unknown> }
const calls = () => $fetch<SlackCall[]>('/api/test/slack-calls')
const post = (init: { method: string, headers: Record<string, string>, body: string }) => fetch('/api/slack/events', init)

/** Waits for a recorded Slack call (lazy handlers run after the ack). */
async function waitForCall(match: (call: SlackCall) => boolean): Promise<SlackCall> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const found = (await calls()).find(match)
    if (found) return found
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw new Error('No matching Slack call was recorded.')
}

const responseUrl = (name: string) => `https://hooks.slack.com/commands/T0000TEST/${name}/${Date.now()}`

describe('slack events route', () => {
  it('acks a signed slash command and responds through the response URL', async () => {
    const hook = responseUrl('ping')
    const response = await post(await fakeSlackCommand({ command: '/ping', responseUrl: hook }, SECRET))
    expect(response.status, await response.clone().text()).toBe(200)
    expect((await waitForCall(call => call.url === hook)).params).toEqual({ text: 'pong' })
  })

  it('routes subcommands and runs handler files registered by modules', async () => {
    const echo = responseUrl('echo')
    await post(await fakeSlackCommand({ command: '/ping', text: 'echo hello "big world"', responseUrl: echo }, SECRET))
    expect((await waitForCall(call => call.url === echo)).params).toEqual({ text: 'hello big world' })
    const remind = responseUrl('remind')
    await post(await fakeSlackCommand({ command: '/remind-crew', text: 'stand up', responseUrl: remind }, SECRET))
    expect((await waitForCall(call => call.url === remind)).params).toEqual({ text: 'Reminder: stand up' })
  })

  it('rejects an unsigned or wrongly signed request with 401 and runs nothing', async () => {
    const hook = responseUrl('unsigned')
    const signed = await fakeSlackCommand({ command: '/ping', responseUrl: hook }, SECRET)
    const unsigned = await post({ ...signed, headers: { 'content-type': 'application/x-www-form-urlencoded' } })
    expect(unsigned.status).toBe(401)
    const wrong = await post(await fakeSlackCommand({ command: '/ping', responseUrl: hook }, 'wrong-secret'))
    expect(wrong.status).toBe(401)
    await new Promise(resolve => setTimeout(resolve, 300))
    expect((await calls()).some(call => call.url === hook)).toBe(false)
  })

  it('runs event handlers, and skips a retry of an event it already took', async () => {
    const eventId = `EvMention${Date.now()}`
    const request = await fakeSlackEvent('app_mention', { eventId, event: { channel: 'C0000TEST', ts: '9.000100', text: '<@U0000BOT> hi' } }, SECRET)
    expect((await post(request)).status).toBe(200)
    await waitForCall(call => call.method === 'chat.postMessage' && call.params.thread_ts === '9.000100')
    const retry = await fakeSlackEvent('app_mention', { eventId, event: { channel: 'C0000TEST', ts: '9.000100', text: '<@U0000BOT> hi' } }, SECRET, { headers: { 'x-slack-retry-num': '1', 'x-slack-retry-reason': 'http_timeout' } })
    expect((await post(retry)).status).toBe(200)
    await new Promise(resolve => setTimeout(resolve, 300))
    expect((await calls()).filter(call => call.method === 'chat.postMessage' && call.params.thread_ts === '9.000100')).toHaveLength(1)
  })

  it('answers Slack\'s URL verification', async () => {
    const body = JSON.stringify({ type: 'url_verification', challenge: 'abc123', token: 'x' })
    const { signSlackRequest } = await import('../src/runtime/testing')
    const response = await post({ method: 'POST', headers: { 'content-type': 'application/json', ...await signSlackRequest(body, SECRET) }, body })
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('abc123')
  })

  it('answers an external select from an options file', async () => {
    const response = await post(await fakeSlackOptions({ actionId: 'pick_project', value: 'wa' }, SECRET))
    expect(await response.json()).toEqual({ options: [{ text: { type: 'plain_text', text: 'Warehouse' }, value: 'warehouse' }] })
  })

  it('stops a request that a middleware file answers', async () => {
    const hook = responseUrl('blocked')
    const response = await post(await fakeSlackCommand({ command: '/ping', userId: 'UBLOCKED', responseUrl: hook }, SECRET))
    expect(await response.json()).toEqual({ response_type: 'ephemeral', text: 'Blocked.' })
    await new Promise(resolve => setTimeout(resolve, 300))
    expect((await calls()).some(call => call.url === hook)).toBe(false)
  })

  it('runs the assistant a module registered for its threads', async () => {
    const thread = { user_id: 'U0000TEST', channel_id: 'D0000TEST', thread_ts: '7.000100', context: {} }
    expect((await post(await fakeSlackEvent('assistant_thread_started', { event: { assistant_thread: thread } }, SECRET))).status).toBe(200)
    expect((await waitForCall(call => call.method === 'assistant.threads.setSuggestedPrompts' && call.params.thread_ts === '7.000100')).params)
      .toMatchObject({ channel_id: 'D0000TEST', prompts: [{ title: 'Status', message: 'What is the status?' }] })
    await post(await fakeSlackEvent('message', { event: { channel: 'D0000TEST', channel_type: 'im', text: 'hello', ts: '7.000200', thread_ts: '7.000100' } }, SECRET))
    expect((await waitForCall(call => call.method === 'chat.postMessage' && call.params.thread_ts === '7.000100')).params).toMatchObject({ text: 'You said: hello' })
  })

  it('fails closed with 501 on the OAuth routes when OAuth is not configured', async () => {
    expect((await fetch('/api/slack/install')).status).toBe(501)
    expect((await fetch('/api/slack/oauth_redirect?code=x&state=y')).status).toBe(501)
  })
})

describe('slack manifest route', () => {
  it('lists the handlers\' commands, events and scopes', async () => {
    const manifest = await $fetch<{ display_information: { name: string }, features: { slash_commands: Array<{ command: string, url: string, usage_hint?: string }> }, settings: { event_subscriptions: { bot_events: string[] } }, oauth_config: { scopes: { bot: string[] } } }>('/api/slack/manifest')
    expect(manifest.display_information.name).toBe('Fixture bot')
    const commands = manifest.features.slash_commands.map(command => command.command)
    expect(commands).toEqual(expect.arrayContaining(['/ping', '/remind-crew']))
    expect(manifest.features.slash_commands.find(command => command.command === '/ping')).toMatchObject({ url: url('/api/slack/events'), usage_hint: '[echo|who|help]' })
    // The built-in App Home and uninstall handlers add their events.
    expect(manifest.settings.event_subscriptions.bot_events).toEqual(expect.arrayContaining(['app_home_opened', 'app_mention', 'app_uninstalled', 'tokens_revoked']))
    expect(manifest.oauth_config.scopes.bot).toEqual(expect.arrayContaining(['app_mentions:read', 'chat:write', 'commands']))
    // The options file and the module's assistant.
    const settings = (manifest as unknown as { settings: { interactivity: Record<string, unknown> } }).settings
    expect(settings.interactivity.message_menu_options_url).toBe(url('/api/slack/events'))
    expect((manifest.features as { assistant_view?: unknown }).assistant_view).toEqual({ assistant_description: 'Answers questions about the fixture.' })
    expect(manifest.oauth_config.scopes.bot).toEqual(expect.arrayContaining(['assistant:write', 'im:history', 'reactions:write']))
    const yaml = await $fetch<string>('/api/slack/manifest?format=yaml', { responseType: 'text' })
    expect(yaml).toContain('    - command: /ping\n')
  })
})

describe('built-in App Home and account linking', () => {
  const slackUser = `ULINK${Date.now()}`

  it('links a Slack user to the signed-in app user through the App Home button', async () => {
    // The App Home shows a Connect button with a signed link.
    const home = await fakeSlackEvent('app_home_opened', { userId: slackUser, event: { tab: 'home', channel: 'D0000TEST' } }, SECRET)
    expect((await post(home)).status).toBe(200)
    const publish = await waitForCall(call => call.method === 'views.publish' && call.params.user_id === slackUser)
    const blocks = (publish.params.view as { blocks: Array<{ accessory?: { action_id?: string, url?: string } }> }).blocks
    const connect = blocks.find(block => block.accessory?.action_id === 'slack_link_connect')?.accessory?.url
    expect(connect).toMatch(/\/api\/slack\/link\?token=/)
    const linkPath = new URL(connect!).pathname + new URL(connect!).search

    // Signed out, the link page sends the user to sign in and back.
    const signedOut = await fetch(linkPath, { redirect: 'manual' })
    expect(signedOut.status).toBe(302)
    expect(signedOut.headers.get('location')).toContain(`redirect=${encodeURIComponent(linkPath)}`)

    const register = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Ada Lovelace', email: 'ada@example.com', password: 'supersecret123' }),
    })
    expect(register.status, await register.clone().text()).toBe(201)
    const cookie = register.headers.getSetCookie().map(value => value.split(';')[0]).join('; ')
    expect(cookie).not.toBe('')

    // Signed in, the page asks to confirm; nothing is linked yet.
    const confirm = await fetch(linkPath, { headers: { cookie } })
    expect(confirm.status).toBe(200)
    const page = await confirm.text()
    expect(page).toContain('<form method="post"')
    expect((await $fetch<{ link: unknown }>(`/api/test/slack-link?team=T0000TEST&user=${slackUser}`)).link).toBeNull()

    const token = new URL(connect!).searchParams.get('token')!
    const form = new URLSearchParams({ token }).toString()
    // A cross-site post is refused.
    const crossSite = await fetch('/api/slack/link', { method: 'POST', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded', 'origin': 'https://evil.example' }, body: form })
    expect(crossSite.status).toBe(403)

    const linked = await fetch('/api/slack/link', { method: 'POST', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded', 'origin': new URL(url('/')).origin }, body: form })
    expect(linked.status, await linked.clone().text()).toBe(200)
    const { link } = await $fetch<{ link: { userId: number, teamId: string, source: string } | null }>(`/api/test/slack-link?team=T0000TEST&user=${slackUser}`)
    expect(link).toMatchObject({ teamId: 'T0000TEST', source: 'link' })
    expect(typeof link!.userId).toBe('number')

    // The token is single use.
    const again = await fetch('/api/slack/link', { method: 'POST', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded', 'origin': new URL(url('/')).origin }, body: form })
    expect(again.status).toBe(400)

    // Handlers see the linked app user.
    const who = responseUrl('who')
    await post(await fakeSlackCommand({ command: '/ping', text: 'who', userId: slackUser, responseUrl: who }, SECRET))
    expect((await waitForCall(call => call.url === who)).params).toEqual({ text: `user:${link!.userId} via:link` })
  })

  it('unlinks with the App Home Disconnect button', async () => {
    const response = await post(await fakeSlackAction({ actionId: 'slack_link_disconnect', userId: slackUser, responseUrl: null }, SECRET))
    expect(response.status).toBe(200)
    for (let attempt = 0; attempt < 50; attempt++) {
      if (!(await $fetch<{ link: unknown }>(`/api/test/slack-link?team=T0000TEST&user=${slackUser}`)).link) break
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    expect((await $fetch<{ link: unknown }>(`/api/test/slack-link?team=T0000TEST&user=${slackUser}`)).link).toBeNull()
  })

  it('refuses an invalid link token', async () => {
    const response = await fetch('/api/slack/link?token=nope')
    expect(response.status).toBe(400)
  })
})
