import type { Installation, PreAuthorizeSlackMiddlewareRequest, SlackOAuthEnv } from 'slack-edge'
import { describe, expect, it, vi } from 'vitest'
import { authorizeSlackToken, consumeSlackLinkNonce, createSlackInstallationStore, createSlackStateStore, forgetSlackToken, slackInstallationKey } from '../../src/runtime/utils/stores'
import { memoryStorage } from './helpers'

const authTest = vi.fn(async (token: string) => ({ botId: `B-${token}`, botUserId: `U-${token}`, botScopes: ['chat:write'], teamId: 'T' }))

const install = (input: Partial<Installation>): Installation => ({ app_id: 'A1', user_id: 'U1', ...input })
const request = (context: Record<string, unknown>) => ({ context } as unknown as PreAuthorizeSlackMiddlewareRequest<SlackOAuthEnv>)

describe('installation store (OAuth mode)', () => {
  it('keys installations by enterprise and team', () => {
    expect(slackInstallationKey({ teamId: 'T1' })).toBe('installations:-:T1')
    expect(slackInstallationKey({ enterpriseId: 'E1', teamId: 'T1' })).toBe('installations:E1:T1')
    expect(slackInstallationKey({ enterpriseId: 'E1', teamId: 'T1', isEnterpriseInstall: true })).toBe('installations:E1:-')
  })

  it('stores, finds and authorizes per workspace, with the installer\'s user token', async () => {
    const storage = memoryStorage()
    const store = createSlackInstallationStore(storage, authTest)
    await store.save(install({ team_id: 'T1', bot_token: 'xoxb-1', user_token: 'xoxp-1', user_scopes: ['users:read'] }), undefined)
    await store.save(install({ team_id: 'T2', bot_token: 'xoxb-2' }), undefined)
    expect((await store.findBotInstallation({ teamId: 'T2' }))?.bot_token).toBe('xoxb-2')
    expect((await store.findUserInstallation({ teamId: 'T1', userId: 'U1' }))?.user_token).toBe('xoxp-1')
    const authorize = store.toAuthorize()
    expect(await authorize(request({ teamId: 'T1', userId: 'U1' }))).toMatchObject({ botToken: 'xoxb-1', botId: 'B-xoxb-1', userToken: 'xoxp-1' })
    expect(await authorize(request({ teamId: 'T2', userId: 'U9' }))).toMatchObject({ botToken: 'xoxb-2', botUserId: 'U-xoxb-2' })
    await expect(authorize(request({ teamId: 'T3' }))).rejects.toThrow(/No installation/)
  })

  it('falls back to an org-wide install for a workspace of the org', async () => {
    const store = createSlackInstallationStore(memoryStorage(), authTest)
    await store.save(install({ enterprise_id: 'E1', is_enterprise_install: true, bot_token: 'xoxb-org' }), undefined)
    expect((await store.findBotInstallation({ enterpriseId: 'E1', teamId: 'T5' }))?.bot_token).toBe('xoxb-org')
    expect(await store.findBotInstallation({ teamId: 'T5' })).toBeUndefined()
  })

  it('deletes a workspace\'s installations without touching others', async () => {
    const storage = memoryStorage()
    const store = createSlackInstallationStore(storage, authTest)
    await store.save(install({ team_id: 'T1', bot_token: 'xoxb-1', user_token: 'xoxp-1' }), undefined)
    await store.save(install({ team_id: 'T10', bot_token: 'xoxb-10' }), undefined)
    await store.deleteAll({ teamId: 'T1' })
    expect(await store.findBotInstallation({ teamId: 'T1' })).toBeUndefined()
    expect(await store.findUserInstallation({ teamId: 'T1', userId: 'U1' })).toBeUndefined()
    expect((await store.findBotInstallation({ teamId: 'T10' }))?.bot_token).toBe('xoxb-10')
  })
})

describe('token authorize cache', () => {
  it('calls auth.test once per token until it is forgotten, and does not cache failures', async () => {
    const test = vi.fn(async () => ({ botId: 'B', botUserId: 'U', botScopes: [] }))
    await authorizeSlackToken('xoxb-cache', test)
    await authorizeSlackToken('xoxb-cache', test)
    expect(test).toHaveBeenCalledTimes(1)
    forgetSlackToken('xoxb-cache')
    await authorizeSlackToken('xoxb-cache', test)
    expect(test).toHaveBeenCalledTimes(2)

    const failing = vi.fn().mockRejectedValueOnce(new Error('invalid_auth')).mockResolvedValue({ botId: 'B', botUserId: 'U', botScopes: [] })
    await expect(authorizeSlackToken('xoxb-fail', failing)).rejects.toThrow(/invalid_auth/)
    expect((await authorizeSlackToken('xoxb-fail', failing)).botToken).toBe('xoxb-fail')
  })
})

describe('state store and link nonces', () => {
  it('issues one-time states that expire', async () => {
    let now = 1_000
    const store = createSlackStateStore(memoryStorage(), () => now)
    const state = await store.issueNewState()
    expect(await store.consume(state)).toBe(true)
    expect(await store.consume(state)).toBe(false)
    const late = await store.issueNewState()
    now += 11 * 60 * 1000
    expect(await store.consume(late)).toBe(false)
    expect(await store.consume('../bad')).toBe(false)
  })

  it('accepts a link nonce once', async () => {
    const storage = memoryStorage()
    expect(await consumeSlackLinkNonce(storage, 'n1', 60)).toBe(true)
    expect(await consumeSlackLinkNonce(storage, 'n1', 60)).toBe(false)
  })
})
