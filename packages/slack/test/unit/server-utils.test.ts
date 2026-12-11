import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SLACK_DEFAULT_TEXTS } from '../../src/runtime/utils/defaults'
import { defineSlackUserResolver } from '../../src/runtime/utils/registry'
import type { SlackLinkStore, SlackRuntimeConfig, SlackUserLink } from '../../src/types'
import { callParams, fakeFetch, memoryStorage } from './helpers'

// An in-memory link store in place of the database one.
const links = new Map<string, SlackUserLink>()
vi.mock('#slack/links', () => ({
  linkStore: {
    find: async (teamId, slackUserId) => links.get(`${teamId}:${slackUserId}`) ?? null,
    findByUser: async userId => [...links.values()].filter(link => link.userId === userId),
    save: async (link) => {
      links.set(`${link.teamId}:${link.slackUserId}`, { ...link, createdAt: new Date() })
    },
    remove: async (teamId, slackUserId) => links.delete(`${teamId}:${slackUserId}`),
  } satisfies SlackLinkStore,
}))

const { createSlackLinkUrl, getSlackUserLink, linkSlackUser, resolveSlackActor, sendSlackToUser, slackLinkBlocks, unlinkSlackUser, useSlackClient } = await import('../../src/runtime/server/utils/slack')
const { slackManifestFor, useSlackInstallationStore } = await import('../../src/runtime/server/app')
const { verifySlackLinkToken } = await import('../../src/runtime/utils/link-token')
const { SLACK_LINK_CONNECT_ACTION, SLACK_LINK_DISCONNECT_ACTION } = await import('../../src/runtime/utils/defaults')

let config: SlackRuntimeConfig
let fetchStub: ReturnType<typeof fakeFetch>
const hooks: Array<[string, unknown]> = []

beforeEach(() => {
  links.clear()
  hooks.length = 0
  config = {
    signingSecret: 's', botToken: 'xoxb-single', clientId: '', clientSecret: '', stateSecret: '', appUrl: '', routeBase: '/api/slack',
    storage: 'slack', linking: true, defaults: { appHome: true, help: true, linking: true, uninstall: true }, text: SLACK_DEFAULT_TEXTS, manifest: {},
  }
  fetchStub = fakeFetch({
    'auth.test': { ok: true, bot_id: 'B', user_id: 'UB' },
    'conversations.open': { ok: true, channel: { id: 'D1' } },
    'chat.postMessage': { ok: true, channel: 'D1', ts: '1.1' },
    'users.info': { ok: true, user: { id: 'U1', team_id: 'T1', is_email_confirmed: true, profile: { email: 'ada@example.com' } } },
  })
  vi.stubGlobal('fetch', fetchStub.fn)
  vi.stubGlobal('useRuntimeConfig', () => ({ slack: config }))
  const storage = memoryStorage()
  vi.stubGlobal('useStorage', () => storage)
  vi.stubGlobal('useNitroApp', () => ({ hooks: { callHook: async (name: string, context: unknown) => {
    hooks.push([name, context])
  } } }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  defineSlackUserResolver(() => null)
})

describe('workspace clients', () => {
  it('uses the bot token in single-workspace mode, with or without a team', async () => {
    await (await useSlackClient()).auth.test()
    await (await useSlackClient('T9')).auth.test()
    expect(fetchStub.calls.map(call => call.headers.get('authorization'))).toEqual(['Bearer xoxb-single', 'Bearer xoxb-single'])
  })

  it('uses each workspace\'s installation in OAuth mode, and needs the team', async () => {
    config = { ...config, botToken: '', clientId: 'cid', clientSecret: 'cs', storage: 'oauth-test' }
    await useSlackInstallationStore(config).save({ app_id: 'A', user_id: 'U', team_id: 'T1', bot_token: 'xoxb-t1' }, undefined)
    await useSlackInstallationStore(config).save({ app_id: 'A', user_id: 'U', team_id: 'T2', bot_token: 'xoxb-t2' }, undefined)
    await (await useSlackClient('T2')).auth.test()
    await (await useSlackClient({ teamId: 'T1' })).auth.test()
    expect(fetchStub.calls.map(call => call.headers.get('authorization'))).toEqual(['Bearer xoxb-t2', 'Bearer xoxb-t1'])
    await expect(useSlackClient('T3')).rejects.toMatchObject({ statusCode: 404 })
    await expect(useSlackClient()).rejects.toMatchObject({ statusCode: 400 })
  })

  it('fails with 501 when nothing is configured', async () => {
    config = { ...config, botToken: '' }
    await expect(useSlackClient()).rejects.toMatchObject({ statusCode: 501 })
  })
})

describe('links and actors', () => {
  it('links and unlinks per workspace, firing the hooks', async () => {
    await linkSlackUser({ teamId: 'T1', slackUserId: 'U1', userId: 7 })
    expect(await getSlackUserLink('U1', 'T1')).toMatchObject({ userId: 7, source: 'link' })
    expect(await getSlackUserLink('U1', 'T2')).toBeNull()
    expect(await unlinkSlackUser({ teamId: 'T1', slackUserId: 'U1' })).toBe(true)
    expect(await unlinkSlackUser({ teamId: 'T1', slackUserId: 'U1' })).toBe(false)
    expect(hooks.map(([name]) => name)).toEqual(['slack:linked', 'slack:unlinked'])
  })

  it('throws 501 when linking is off', async () => {
    config = { ...config, linking: false }
    await expect(linkSlackUser({ teamId: 'T1', slackUserId: 'U1', userId: 7 })).rejects.toMatchObject({ statusCode: 501 })
    expect(await getSlackUserLink('U1', 'T1')).toBeNull()
  })

  it('resolves the actor from the link first, then the host resolver', async () => {
    const resolver = vi.fn(() => 42)
    defineSlackUserResolver(resolver)
    expect(await resolveSlackActor({ userId: 'U1', teamId: 'T1' })).toMatchObject({ userId: 42, via: 'resolver', email: 'ada@example.com' })
    expect(resolver).toHaveBeenCalledWith(expect.objectContaining({ slackUserId: 'U1', teamId: 'T1', email: 'ada@example.com' }))
    await linkSlackUser({ teamId: 'T1', slackUserId: 'U1', userId: 7 })
    expect(await resolveSlackActor({ userId: 'U1', teamId: 'T1' })).toMatchObject({ userId: 7, via: 'link' })
    defineSlackUserResolver(() => null)
    expect(await resolveSlackActor({ userId: 'U2', teamId: 'T1' })).toMatchObject({ userId: null, via: null })
  })

  it('names the missing scope when the profile cannot be loaded', async () => {
    vi.stubGlobal('fetch', fakeFetch({ 'users.info': { ok: false, error: 'missing_scope', needed: 'users:read', provided: 'chat:write' } }).fn)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(await resolveSlackActor({ userId: 'U-scope', teamId: 'T1' })).toMatchObject({ profile: null, userId: null })
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('the bot token lacks the `users:read` scope'))
    warn.mockRestore()
  })

  it('asks for users:read in the manifest when linking is on or a resolver is set', () => {
    defineSlackUserResolver(() => null)
    expect(slackManifestFor('https://app.test').oauth_config.scopes.bot).toEqual(expect.arrayContaining(['im:write', 'users:read']))
    config = { ...config, linking: false }
    expect(slackManifestFor('https://app.test').oauth_config.scopes.bot).toContain('users:read')
  })

  it('creates a signed link URL for a custom App Home, and null when linking is off', async () => {
    const url = await createSlackLinkUrl({ teamId: 'T1', slackUserId: 'U1', origin: 'https://app.test/' })
    expect(url).toMatch(/^https:\/\/app\.test\/api\/slack\/link\?token=/)
    const token = new URL(url!).searchParams.get('token')
    expect(await verifySlackLinkToken('s', token)).toMatchObject({ teamId: 'T1', slackUserId: 'U1' })
    config = { ...config, appUrl: 'https://configured.test' }
    expect(await createSlackLinkUrl({ teamId: 'T1', slackUserId: 'U1' })).toMatch(/^https:\/\/configured\.test\/api\/slack\/link\?token=/)
    config = { ...config, linking: false }
    expect(await createSlackLinkUrl({ teamId: 'T1', slackUserId: 'U1', origin: 'https://app.test' })).toBeNull()
  })

  it('builds the link section of the built-in Home for a Home of your own', async () => {
    const [connect] = await slackLinkBlocks({ userId: 'U1', teamId: 'T1', origin: 'https://app.test' })
    expect(connect).toMatchObject({ accessory: { action_id: SLACK_LINK_CONNECT_ACTION, url: expect.stringContaining('https://app.test/api/slack/link?token=') } })
    await linkSlackUser({ teamId: 'T1', slackUserId: 'U1', userId: 7 })
    expect(await slackLinkBlocks({ userId: 'U1', teamId: 'T1' })).toEqual([expect.objectContaining({ accessory: expect.objectContaining({ action_id: SLACK_LINK_DISCONNECT_ACTION }) })])
    config = { ...config, linking: false }
    expect(await slackLinkBlocks({ userId: 'U1', teamId: 'T1' })).toEqual([])
  })

  it('DMs every linked account of a user, and nobody without a link', async () => {
    await linkSlackUser({ teamId: 'T1', slackUserId: 'U1', userId: 7 })
    await linkSlackUser({ teamId: 'T2', slackUserId: 'U5', userId: 7 })
    expect(await sendSlackToUser(7, { text: 'Your shift starts soon' })).toBe(2)
    expect(await sendSlackToUser(8, { text: 'Nobody' })).toBe(0)
    const opened = fetchStub.calls.filter(call => call.url.endsWith('/conversations.open')).map(call => callParams(call).users)
    expect(opened).toEqual(['U1', 'U5'])
  })
})
