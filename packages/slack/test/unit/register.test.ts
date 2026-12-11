import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Nuxt } from '@nuxt/schema'
import { afterAll, describe, expect, it } from 'vitest'
import { getRegisteredSlackHandlers, registerSlackHandler, slackHandlersTemplate, slackKindFromPath } from '../../src/runtime/utils/register'
import { scanSlackHandlers } from '../../src/runtime/utils/scan'
import { defineSlackAction, defineSlackAssistant, defineSlackCommand, defineSlackEvent, defineSlackMessage, defineSlackMiddleware, defineSlackOptions, defineSlackShortcut, defineSlackView, isSlackHandler, slackHandlerKey } from '../../src/runtime/utils/define'

const dir = await mkdtemp(join(tmpdir(), 'slack-handlers-'))
afterAll(() => rm(dir, { recursive: true, force: true }))

describe('handler scan and registry', () => {
  it('scans handler files recursively, skipping _ files, _ folders and .d.ts', async () => {
    await mkdir(join(dir, 'commands/_lib'), { recursive: true })
    await mkdir(join(dir, 'events'), { recursive: true })
    for (const file of ['commands/ping.ts', 'commands/_shared.ts', 'commands/_lib/x.ts', 'events/home.ts', 'misc.mjs', 'types.d.ts']) {
      await writeFile(join(dir, file), 'export default {}\n')
    }
    const found = await scanSlackHandlers([dir, join(dir, 'missing')])
    expect(found).toEqual([
      { file: join(dir, 'commands/ping.ts'), kind: 'command' },
      { file: join(dir, 'events/home.ts'), kind: 'event' },
      { file: join(dir, 'misc.mjs') },
    ])
  })

  it('names the kind from the folder', () => {
    expect(slackKindFromPath('actions/a.ts')).toBe('action')
    expect(slackKindFromPath('views/v.ts')).toBe('view')
    expect(slackKindFromPath('shortcuts/s.ts')).toBe('shortcut')
    expect(slackKindFromPath('messages/m.ts')).toBe('message')
    expect(slackKindFromPath('options/o.ts')).toBe('options')
    expect(slackKindFromPath('middleware/log.ts')).toBe('middleware')
    expect(slackKindFromPath('assistant/index.ts')).toBe('assistant')
    expect(slackKindFromPath('option/o.ts')).toBeUndefined()
    expect(slackKindFromPath('other/m.ts')).toBeUndefined()
  })

  it('generates the virtual module with namespace imports', () => {
    const code = slackHandlersTemplate([{ file: '/app/server/slack/commands/ping.ts', kind: 'command' }, { file: '/mod/handler.mjs' }], '/app')
    expect(code).toBe([
      'import * as handler0 from "/app/server/slack/commands/ping"',
      'import * as handler1 from "/mod/handler"',
      'export const handlers = [{ source: "server/slack/commands/ping.ts", kind: "command", handler: handler0.default }, { source: "../mod/handler.mjs", kind: null, handler: handler1.default }]',
      '',
    ].join('\n'))
    expect(slackHandlersTemplate([])).toBe('\nexport const handlers = []\n')
  })

  it('registers handler files from modules once, and checks the kind', () => {
    const nuxt = { options: {} } as unknown as Nuxt
    registerSlackHandler(nuxt, { kind: 'command', file: '/mod/a.ts' })
    registerSlackHandler(nuxt, { kind: 'command', file: '/mod/a.ts' })
    registerSlackHandler(nuxt, { file: '/mod/b.ts' })
    registerSlackHandler(nuxt, { kind: 'assistant', file: '/mod/c.ts' })
    expect(getRegisteredSlackHandlers(nuxt)).toEqual([{ file: '/mod/a.ts', kind: 'command' }, { file: '/mod/b.ts' }, { file: '/mod/c.ts', kind: 'assistant' }])
    expect(() => registerSlackHandler(nuxt, { kind: 'nope' as 'command', file: '/x' })).toThrow(/Unknown handler kind/)
  })
})

describe('defineSlack* metadata', () => {
  const handler = async () => undefined
  it('tags each definition with its kind and keeps its metadata', () => {
    const command = defineSlackCommand({ command: '/ping', description: 'Ping', usageHint: '[text]', handler })
    expect(command).toMatchObject({ kind: 'command', command: '/ping', description: 'Ping', usageHint: '[text]' })
    expect(defineSlackEvent({ event: 'app_mention', handler })).toMatchObject({ kind: 'event', event: 'app_mention' })
    expect(defineSlackAction({ actionId: 'go' }).kind).toBe('action')
    expect(defineSlackView({ callbackId: 'v' }).kind).toBe('view')
    expect(defineSlackShortcut({ callbackId: 's', name: 'S', description: 'S' }).kind).toBe('shortcut')
    expect(defineSlackMessage({ handler }).kind).toBe('message')
    expect(defineSlackOptions({ actionId: 'p', ack: async () => ({ options: [] }) })).toMatchObject({ kind: 'options', actionId: 'p' })
    expect(defineSlackMiddleware({ stage: 'beforeAuthorize', handler })).toMatchObject({ kind: 'middleware', stage: 'beforeAuthorize' })
    expect(defineSlackAssistant({ description: 'Help' })).toMatchObject({ kind: 'assistant', description: 'Help' })
    expect(isSlackHandler(command)).toBe(true)
    expect(isSlackHandler({ kind: 'nope' })).toBe(false)
    expect(isSlackHandler(null)).toBe(false)
  })

  it('rejects a command without a slash', () => {
    expect(() => defineSlackCommand({ command: 'ping' })).toThrow(/starts with/)
  })

  it('gives the replacement keys', () => {
    expect(slackHandlerKey(defineSlackCommand({ command: '/a' }))).toBe('command:/a')
    expect(slackHandlerKey(defineSlackEvent({ event: 'app_home_opened', handler }))).toBe('event:app_home_opened')
    expect(slackHandlerKey(defineSlackAction({ actionId: 'x' }))).toBe('action:x')
    expect(slackHandlerKey(defineSlackAction({ actionId: /x/ }))).toBeNull()
    expect(slackHandlerKey(defineSlackMessage({ handler }))).toBeNull()
    expect(slackHandlerKey(defineSlackOptions({ actionId: 'p', ack: async () => ({ options: [] }) }))).toBe('options:p')
    expect(slackHandlerKey(defineSlackMiddleware({ handler }))).toBeNull()
    expect(slackHandlerKey(defineSlackAssistant({}))).toBe('assistant')
  })
})
