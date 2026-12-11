import * as h3 from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSlackCommand, fakeSlackEvent } from '../../src/runtime/testing'
import { SLACK_DEFAULT_TEXTS } from '../../src/runtime/utils/defaults'
import type { SlackRuntimeConfig } from '../../src/types'
import { fakeFetch, memoryStorage } from './helpers'

// The routes rely on Nitro's auto-imports: h3's own, plus stand-ins for the runtime config, storage and hooks.
const SECRET = 'route-secret'
let config: SlackRuntimeConfig
let fetchStub: ReturnType<typeof fakeFetch>
const storage = memoryStorage()

function baseConfig(): SlackRuntimeConfig {
  return {
    signingSecret: SECRET,
    botToken: 'xoxb-route',
    clientId: '',
    clientSecret: '',
    stateSecret: '',
    appUrl: 'https://app.test',
    routeBase: '/api/slack',
    storage: 'slack',
    linking: false,
    defaults: { appHome: true, help: true, linking: true, uninstall: true },
    text: SLACK_DEFAULT_TEXTS,
    manifest: { name: 'Route app' },
  }
}

beforeEach(() => {
  config = baseConfig()
  fetchStub = fakeFetch({ 'auth.test': { ok: true, team_id: 'T0000TEST', user_id: 'UBOT', bot_id: 'BBOT' } })
  vi.stubGlobal('fetch', fetchStub.fn)
  for (const name of ['defineEventHandler', 'readRawBody', 'getRequestHeaders', 'setResponseStatus', 'getRequestURL', 'getQuery', 'setResponseHeader', 'createError'] as const) {
    vi.stubGlobal(name, h3[name])
  }
  vi.stubGlobal('useRuntimeConfig', () => ({ slack: config }))
  vi.stubGlobal('useStorage', () => storage)
  vi.stubGlobal('useNitroApp', () => ({ hooks: { callHook: async () => undefined } }))
})
afterEach(() => {
  vi.unstubAllGlobals()
})

async function call(route: string, init: RequestInit & { url?: string } = {}) {
  const { default: handler } = await import(`../../src/runtime/server/routes/${route}.ts`) as { default: h3.EventHandler }
  const app = h3.createApp().use(handler)
  const response = await h3.toWebHandler(app)(new Request(init.url ?? 'https://app.test/api/slack/events', init))
  return response
}

describe('events route', () => {
  it('fails closed with 501 without a signing secret, or without a token or OAuth credentials', async () => {
    const request = await fakeSlackCommand({ command: '/ping' }, SECRET)
    config.signingSecret = ''
    expect((await call('events.post', request)).status).toBe(501)
    config = { ...baseConfig(), botToken: '' }
    expect((await call('events.post', request)).status).toBe(501)
    config = { ...baseConfig(), botToken: '', clientId: 'id' }
    expect((await call('events.post', request)).status).toBe(501)
  })

  it('answers 401 to an unsigned request before building the app', async () => {
    const signed = await fakeSlackCommand({ command: '/ping' }, SECRET)
    const response = await call('events.post', { ...signed, headers: { 'content-type': 'application/x-www-form-urlencoded' } })
    expect(response.status).toBe(401)
    expect(fetchStub.calls).toEqual([])
  })

  it('answers Slack\'s certificate check without a signature', async () => {
    const response = await call('events.post', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'ssl_check=1&token=x' })
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('')
  })

  it('runs a signed command and acks it', async () => {
    const hook = 'https://hooks.slack.com/commands/T0000TEST/1/route'
    const response = await call('events.post', await fakeSlackCommand({ command: '/ping', responseUrl: hook }, SECRET))
    expect(response.status).toBe(200)
    expect(fetchStub.calls.find(entry => entry.url === hook)?.body).toBe(JSON.stringify({ text: 'pong' }))
  })

  it('takes an event no handler listens to, so Slack does not retry it', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const response = await call('events.post', await fakeSlackEvent('reaction_added', { event: { reaction: 'x' } }, SECRET))
    expect(response.status).toBe(200)
  })

  it('acks a retry of an event already taken without running it again', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const first = await fakeSlackEvent('app_mention', { eventId: 'EvRoute1', event: { channel: 'C1', ts: '1.1', text: 'hi' } }, SECRET)
    expect((await call('events.post', first)).status).toBe(200)
    const retry = await fakeSlackEvent('app_mention', { eventId: 'EvRoute1', event: { channel: 'C1', ts: '1.1', text: 'hi' } }, SECRET, { headers: { 'x-slack-retry-num': '1' } })
    const response = await call('events.post', retry)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('')
    expect(await storage.getItem('events:T0000TEST:EvRoute1')).not.toBeNull()
  })
})

describe('OAuth and manifest routes', () => {
  it('fail closed with 501 without OAuth credentials', async () => {
    expect((await call('install.get', { url: 'https://app.test/api/slack/install' })).status).toBe(501)
    expect((await call('oauth-redirect.get', { url: 'https://app.test/api/slack/oauth_redirect?code=a&state=b' })).status).toBe(501)
  })

  it('starts the OAuth flow with a state when configured', async () => {
    config = { ...baseConfig(), botToken: '', clientId: 'cid', clientSecret: 'csecret' }
    const response = await call('install.get', { url: 'https://app.test/api/slack/install' })
    expect(response.status).toBeLessThan(400)
    expect(await storage.getKeys('states:')).not.toEqual([])
  })

  it('serves the manifest as JSON and YAML', async () => {
    const json = await call('manifest.get', { url: 'https://app.test/api/slack/manifest' })
    const manifest = await json.json() as { features: { slash_commands: Array<{ command: string, url: string }> } }
    expect(manifest.features.slash_commands).toEqual([expect.objectContaining({ command: '/ping', url: 'https://app.test/api/slack/events' })])
    const yaml = await call('manifest.get', { url: 'https://app.test/api/slack/manifest?format=yaml' })
    expect(await yaml.text()).toContain('display_information:\n  name: Route app\n')
  })
})
