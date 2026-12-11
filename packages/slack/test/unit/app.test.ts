import { SlackApp } from 'slack-edge'
import type { SlackEdgeAppEnv } from 'slack-edge'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSlackAction, fakeSlackCommand, fakeSlackEvent, fakeSlackOptions, signSlackRequest } from '../../src/runtime/testing'
import { defineSlackAction, defineSlackAssistant, defineSlackCommand, defineSlackEvent, defineSlackMiddleware, defineSlackOptions } from '../../src/runtime/utils/define'
import { SLACK_DEFAULT_TEXTS } from '../../src/runtime/utils/defaults'
import { installSlackHandlers, resolveSlackRegistry } from '../../src/runtime/utils/install'
import type { SlackAppRegistrar } from '../../src/runtime/utils/install'
import { authorizeSlackToken } from '../../src/runtime/utils/stores'
import type { SlackHandler } from '../../src/types'
import { callParams, fakeFetch } from './helpers'

const SECRET = 'test-signing-secret'
const URL_ = 'https://app.test/api/slack/events'

let fetchStub: ReturnType<typeof fakeFetch>
beforeEach(() => {
  fetchStub = fakeFetch({ 'auth.test': { ok: true, team_id: 'T1', user_id: 'UBOT', bot_id: 'BBOT' } })
  vi.stubGlobal('fetch', fetchStub.fn)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function makeApp(handlers: SlackHandler[], defaults: SlackHandler[] = []) {
  const app = new SlackApp<SlackEdgeAppEnv>({
    env: { SLACK_SIGNING_SECRET: SECRET, SLACK_BOT_TOKEN: 'xoxb-test' },
    authorize: async () => authorizeSlackToken('xoxb-test'),
  })
  const installed = installSlackHandlers(app as unknown as SlackAppRegistrar, handlers.map(handler => ({ handler, source: 'test' })), defaults, { text: SLACK_DEFAULT_TEXTS })
  const pending: Promise<unknown>[] = []
  const run = async (init: { method: string, headers: Record<string, string>, body: string }) => {
    const response = await app.run(new Request(URL_, init), { waitUntil: promise => pending.push(promise) })
    await Promise.all(pending)
    return response
  }
  return { app, run, installed }
}

const responses = () => fetchStub.calls.filter(call => call.url.startsWith('https://hooks.slack.com/')).map(call => JSON.parse(call.body) as Record<string, unknown>)

describe('request signature', () => {
  const ping = defineSlackCommand({ command: '/ping', async handler({ context }) {
    await context.respond({ text: 'pong' })
  } })

  it('accepts a correctly signed command, acks it and runs the handler after the ack', async () => {
    const { run } = makeApp([ping])
    const response = await run(await fakeSlackCommand({ command: '/ping' }, SECRET))
    expect(response.status).toBe(200)
    expect(responses()).toEqual([{ text: 'pong' }])
  })

  it('rejects a bad signature, a tampered body and an old timestamp with 401', async () => {
    const { run } = makeApp([ping])
    expect((await run(await fakeSlackCommand({ command: '/ping' }, 'wrong-secret'))).status).toBe(401)
    const signed = await fakeSlackCommand({ command: '/ping' }, SECRET)
    expect((await run({ ...signed, body: `${signed.body}&x=1` })).status).toBe(401)
    const old = await fakeSlackCommand({ command: '/ping' }, SECRET, { timestamp: Math.floor(Date.now() / 1000) - 600 })
    expect((await run(old)).status).toBe(401)
    expect(responses()).toEqual([])
  })

  it('signs like Slack: v0 HMAC-SHA-256 of v0:timestamp:body', async () => {
    const headers = await signSlackRequest('body', 'secret', 1_700_000_000)
    expect(headers['x-slack-request-timestamp']).toBe('1700000000')
    expect(headers['x-slack-signature']).toMatch(/^v0=[0-9a-f]{64}$/)
  })
})

describe('commands', () => {
  const seen: string[] = []
  const ops = defineSlackCommand({
    command: '/ops',
    subcommands: {
      'ping': { description: 'Ping', handler: async ({ context, args }) => {
        seen.push(`ping:${args.args.join(',')}`)
        await context.respond({ text: 'pong' })
      } },
      'shift list': { handler: async ({ args }) => {
        seen.push(`list:${String(args.flags.all)}`)
      } },
      'boom': { handler: async () => {
        throw new Error('boom')
      } },
    },
  })

  it('routes subcommands with their arguments', async () => {
    const { run } = makeApp([ops])
    await run(await fakeSlackCommand({ command: '/ops', text: 'ping a b' }, SECRET))
    await run(await fakeSlackCommand({ command: '/ops', text: 'shift list --all' }, SECRET))
    expect(seen).toEqual(['ping:a,b', 'list:true'])
  })

  it('answers help, no text and unknown subcommands with the generated usage', async () => {
    const { run } = makeApp([ops])
    await run(await fakeSlackCommand({ command: '/ops', text: 'help' }, SECRET))
    await run(await fakeSlackCommand({ command: '/ops' }, SECRET))
    await run(await fakeSlackCommand({ command: '/ops', text: 'dance' }, SECRET))
    const [help, empty, unknown] = responses()
    expect(help).toMatchObject({ response_type: 'ephemeral' })
    expect(String(help!.text)).toContain('• `/ops ping` – Ping')
    expect(empty).toEqual(help)
    expect(String(unknown!.text)).toMatch(/^Unknown subcommand "dance"\.\n\*Usage: \/ops\*/)
  })

  it('logs a failing handler and tells the user, ephemerally', async () => {
    const { run } = makeApp([ops])
    const response = await run(await fakeSlackCommand({ command: '/ops', text: 'boom' }, SECRET))
    expect(response.status).toBe(200)
    expect(responses()).toEqual([{ text: SLACK_DEFAULT_TEXTS.error, response_type: 'ephemeral', replace_original: false }])
    expect(console.error).toHaveBeenCalled()
  })

  it('answers with an ephemeral error when the ack throws', async () => {
    const { run } = makeApp([defineSlackCommand({ command: '/bad', ack: async () => {
      throw new Error('ack')
    } })])
    const response = await run(await fakeSlackCommand({ command: '/bad' }, SECRET))
    expect(await response.json()).toEqual({ response_type: 'ephemeral', text: SLACK_DEFAULT_TEXTS.error })
  })

  it('uses a help subcommand the command defines itself', async () => {
    const { run } = makeApp([defineSlackCommand({ command: '/own', subcommands: { help: { handler: async ({ context }) => {
      await context.respond({ text: 'my help' })
    } } } })])
    await run(await fakeSlackCommand({ command: '/own', text: 'help' }, SECRET))
    expect(responses()).toEqual([{ text: 'my help' }])
  })
})

describe('events, actions and built-in handlers', () => {
  it('runs event handlers and reports their failure in the channel', async () => {
    const handled: string[] = []
    const { run } = makeApp([
      defineSlackEvent({ event: 'app_mention', handler: async ({ payload }) => {
        handled.push(payload.text)
      } }),
      defineSlackEvent({ event: 'reaction_added', handler: async () => {
        throw new Error('nope')
      } }),
    ])
    await run(await fakeSlackEvent('app_mention', { event: { text: 'hi bot', channel: 'C1', ts: '1.1' } }, SECRET))
    expect(handled).toEqual(['hi bot'])
    await run(await fakeSlackEvent('reaction_added', { event: { reaction: 'x', item: { type: 'message', channel: 'C1', ts: '1.1' }, item_user: 'U2' } }, SECRET))
    const ephemeral = fetchStub.calls.find(call => call.url.endsWith('/chat.postEphemeral'))
    expect(ephemeral && callParams(ephemeral)).toMatchObject({ channel: 'C1', user: 'U0000TEST', text: SLACK_DEFAULT_TEXTS.error })
  })

  it('replaces a built-in handler with an app handler of the same key, and keeps the others', async () => {
    const calls: string[] = []
    const builtInHome = defineSlackEvent({ event: 'app_home_opened', handler: async () => {
      calls.push('built-in home')
    } })
    const builtInAction = defineSlackAction({ actionId: 'slack_link_connect', handler: async () => {
      calls.push('built-in action')
    } })
    const { run, installed } = makeApp([defineSlackEvent({ event: 'app_home_opened', handler: async () => {
      calls.push('app home')
    } })], [builtInHome, builtInAction])
    expect(installed).toHaveLength(2)
    await run(await fakeSlackEvent('app_home_opened', { event: { tab: 'home', channel: 'D1' } }, SECRET))
    await run(await fakeSlackAction({ actionId: 'slack_link_connect' }, SECRET))
    expect(calls).toEqual(['app home', 'built-in action'])
  })

  it('acks an action without an ack handler with an empty 200', async () => {
    const { run } = makeApp([defineSlackAction({ actionId: 'go' })])
    const response = await run(await fakeSlackAction({ actionId: 'go', value: '1' }, SECRET))
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('')
  })

  it('skips registry files without a handler and warns on a kind mismatch', () => {
    const command = defineSlackCommand({ command: '/a' })
    const resolved = resolveSlackRegistry([
      { source: 'a.ts', kind: 'command', handler: command },
      { source: 'b.ts', handler: undefined },
      { source: 'c.ts', kind: 'event', handler: command },
    ])
    expect(resolved.map(entry => entry.source)).toEqual(['a.ts', 'c.ts'])
    expect(console.warn).toHaveBeenCalledTimes(2)
  })
})

describe('options, middleware and the assistant', () => {
  it('answers an external select with the options of its handler, and with none when it throws', async () => {
    const { run } = makeApp([
      defineSlackOptions({ actionId: 'pick_project', ack: async ({ payload }) => ({
        options: [{ text: { type: 'plain_text', text: `Found ${payload.value}` }, value: payload.value }],
      }) }),
      defineSlackOptions({ actionId: /^broken_/, ack: async () => {
        throw new Error('db down')
      } }),
    ])
    const found = await run(await fakeSlackOptions({ actionId: 'pick_project', value: 'web' }, SECRET))
    expect(await found.json()).toEqual({ options: [{ text: { type: 'plain_text', text: 'Found web' }, value: 'web' }] })
    const broken = await run(await fakeSlackOptions({ actionId: 'broken_select' }, SECRET))
    expect(await broken.json()).toEqual({ options: [] })
    expect(console.error).toHaveBeenCalled()
  })

  it('runs middleware before and after authorize, in order, and stops a request that one answers', async () => {
    const seen: string[] = []
    const { run } = makeApp([
      defineSlackMiddleware({ stage: 'beforeAuthorize', handler: async ({ context }) => {
        seen.push(`before:${context.userId}`)
        if (context.userId === 'UBLOCKED') return { status: 200, body: { response_type: 'ephemeral', text: 'Not for you.' } }
      } }),
      defineSlackMiddleware({ handler: async ({ context }) => {
        seen.push(`after:${typeof context.client.chat.postMessage}`)
      } }),
      defineSlackCommand({ command: '/ping', handler: async () => {
        seen.push('command')
      } }),
    ])
    await run(await fakeSlackCommand({ command: '/ping' }, SECRET))
    expect(seen).toEqual(['before:U0000TEST', 'after:function', 'command'])
    seen.length = 0
    const blocked = await run(await fakeSlackCommand({ command: '/ping', userId: 'UBLOCKED' }, SECRET))
    expect(await blocked.json()).toEqual({ response_type: 'ephemeral', text: 'Not for you.' })
    expect(seen).toEqual(['before:UBLOCKED'])
  })

  it('fails the request when a middleware throws', async () => {
    const { run } = makeApp([defineSlackMiddleware({ handler: async () => {
      throw new Error('broken check')
    } })])
    await expect(run(await fakeSlackCommand({ command: '/ping' }, SECRET))).rejects.toThrow('broken check')
    expect(console.error).toHaveBeenCalled()
  })

  it('runs the assistant for its thread events and DMs, and installs only the first assistant', async () => {
    const seen: string[] = []
    const assistant = defineSlackAssistant({
      threadStarted: async ({ context, payload }) => {
        seen.push(`started:${payload.assistant_thread.user_id}`)
        await context.setSuggestedPrompts({ prompts: ['What is on today?'] })
      },
      userMessage: async ({ context, payload }) => {
        seen.push(`message:${'text' in payload ? payload.text : ''}`)
        await context.setStatus({ status: 'is thinking...' })
        await context.say({ text: 'Here you go.' })
      },
    })
    const second = defineSlackAssistant({ userMessage: async () => {
      seen.push('second')
    } })
    const { run, installed } = makeApp([assistant, second])
    expect(installed).toEqual([assistant])
    const thread = { user_id: 'U0000TEST', channel_id: 'D1', thread_ts: '1.1', context: {} }
    await run(await fakeSlackEvent('assistant_thread_started', { event: { assistant_thread: thread } }, SECRET))
    await run(await fakeSlackEvent('message', { event: { channel: 'D1', channel_type: 'im', text: 'hi', ts: '1.2', thread_ts: '1.1' } }, SECRET))
    expect(seen).toEqual(['started:U0000TEST', 'message:hi'])
    const methods = fetchStub.calls.map(call => new URL(call.url).pathname.replace(/^\/api\//, ''))
    expect(methods).toEqual(expect.arrayContaining(['assistant.threads.setSuggestedPrompts', 'assistant.threads.setStatus', 'chat.postMessage']))
    const posted = fetchStub.calls.find(call => call.url.endsWith('/chat.postMessage'))
    expect(posted && callParams(posted)).toMatchObject({ channel: 'D1', thread_ts: '1.1', text: 'Here you go.' })
  })
})
