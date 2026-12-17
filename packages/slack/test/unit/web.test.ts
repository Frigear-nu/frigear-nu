import { SlackAPIClient } from 'slack-edge'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  slackOpenModal,
  slackPostMessage,
  slackPublishHome,
  slackRespond,
  slackUpdateModal,
  slackUserByEmail,
  slackUserInfo,
  toSlackUserProfile,
} from '../../src/runtime/utils/web'
import { callParams, fakeFetch } from './helpers'

let stub: ReturnType<typeof fakeFetch>
const client = () => new SlackAPIClient('xoxb-test')

beforeEach(() => {
  stub = fakeFetch({
    'conversations.open': { ok: true, channel: { id: 'D42' } },
    'chat.postMessage': { ok: true, channel: 'D42', ts: '1.2' },
    'views.open': { ok: true, view: { id: 'V1' } },
    'users.info': { ok: true, user: { id: 'U1', team_id: 'T1', name: 'ada', is_email_confirmed: true, profile: { email: 'Ada@Example.com', display_name: 'Ada' } } },
    'users.lookupByEmail': { ok: false, error: 'users_not_found' },
  })
  vi.stubGlobal('fetch', stub.fn)
})
afterEach(() => vi.unstubAllGlobals())

const call = (method: string) => stub.calls.find(entry => entry.url.endsWith(`/${method}`))

describe('Web API helpers', () => {
  it('opens the DM when sending to a user', async () => {
    expect(await slackPostMessage(client(), { user: 'U1', text: 'Hi', threadTs: '1.0' })).toEqual({ channel: 'D42', ts: '1.2' })
    expect(callParams(call('conversations.open')!)).toMatchObject({ users: 'U1' })
    expect(callParams(call('chat.postMessage')!)).toMatchObject({ channel: 'D42', text: 'Hi', thread_ts: '1.0' })
    expect(call('chat.postMessage')!.headers.get('authorization')).toBe('Bearer xoxb-test')
  })

  it('posts to a channel without opening a DM, and needs a target', async () => {
    await slackPostMessage(client(), { channel: 'C1', text: 'Hi' })
    expect(call('conversations.open')).toBeUndefined()
    await expect(slackPostMessage(client(), { text: 'Hi' })).rejects.toThrow(/channel/)
  })

  it('opens and updates modals and publishes the home tab', async () => {
    const view = { type: 'modal' as const, title: { type: 'plain_text' as const, text: 'T' }, blocks: [] }
    expect(await slackOpenModal(client(), 'trigger', view)).toEqual({ viewId: 'V1' })
    await slackUpdateModal(client(), { viewId: 'V1', view })
    expect(callParams(call('views.update')!)).toMatchObject({ view_id: 'V1' })
    await expect(slackUpdateModal(client(), { view })).rejects.toThrow(/viewId/)
    await slackPublishHome(client(), 'U1', [])
    expect(callParams(call('views.publish')!)).toMatchObject({ user_id: 'U1', view: { type: 'home', blocks: [] } })
  })

  it('reads profiles with a confirmed email, and null for unknown emails', async () => {
    expect(await slackUserInfo(client(), 'U1')).toMatchObject({ id: 'U1', teamId: 'T1', email: 'ada@example.com', displayName: 'Ada' })
    expect(await slackUserByEmail(client(), 'nobody@example.com')).toBeNull()
    expect(toSlackUserProfile({ id: 'U2', is_email_confirmed: false, profile: { email: 'x@y.z' } }).email).toBeNull()
  })

  it('responds only to Slack response URLs', async () => {
    await slackRespond('https://hooks.slack.com/commands/T1/1/abc', { text: 'Done', responseType: 'ephemeral' })
    expect(JSON.parse(stub.calls.at(-1)!.body)).toEqual({ text: 'Done', response_type: 'ephemeral' })
    await expect(slackRespond('https://evil.example/hook', { text: 'x' })).rejects.toThrow(/response_url/)
    await expect(slackRespond('http://hooks.slack.com/x', { text: 'x' })).rejects.toThrow(/response_url/)
  })
})
