import { afterEach, describe, expect, it, vi } from 'vitest'
import type { H3Event } from 'h3'
import type { Nuxt } from '@nuxt/schema'
import { buildRecordedAction, defineActionListener, dispatchRecordedAction, fillRecordPath } from '../../src/runtime/server/actions'
import type { RecordedAction, RecordedActionsRegistry } from '../../src/runtime/server/actions'
import { recordedActionsTemplate, recordedActionsTypes, registerActionListener, registerActions } from '../../src/runtime/utils/actions'

// A stand-in Nuxt whose registry is already defined, so the build-time calls only touch `nuxt.options`.
const fakeNuxt = () => ({ options: { rootDir: '/app', _recordedActionsRegistry: true } }) as unknown as Nuxt

const sessionEvent = (overrides: Record<string, unknown> = {}) => ({
  context: { auth: { kind: 'session', user: { id: 7 } } },
  ...overrides,
}) as unknown as H3Event

const catalogue: RecordedActionsRegistry['actions'] = {
  'crew.member.approved': { module: 'crew', kind: 'change', feed: true, share: 'subject', icon: 'i-lucide-user-check', labelKey: 'audit.actions.crew.member.approved' },
}

afterEach(() => vi.restoreAllMocks())

describe('registerActions', () => {
  it('catalogues actions with their module, feed flag and label key', () => {
    const nuxt = fakeNuxt()
    registerActions(nuxt, { module: 'crew', actions: { 'crew.member.approved': { kind: 'change', feed: true }, 'crew.mediaOptOuts.exported': { kind: 'download', labelKey: 'crew.x' }, 'crew.shift.taken': { kind: 'change', feed: true, share: 'group' } } })
    expect(nuxt.options._recordedActions).toEqual({
      'crew.member.approved': { module: 'crew', kind: 'change', feed: true, share: 'subject', labelKey: 'audit.actions.crew.member.approved' },
      'crew.mediaOptOuts.exported': { module: 'crew', kind: 'download', feed: false, share: 'subject', labelKey: 'crew.x' },
      'crew.shift.taken': { module: 'crew', kind: 'change', feed: true, share: 'group', labelKey: 'audit.actions.crew.shift.taken' },
    })
  })

  it('accepts the same definition twice and refuses a different one or a bad id', () => {
    const nuxt = fakeNuxt()
    registerActions(nuxt, { module: 'crew', actions: { 'crew.member.approved': { kind: 'change' } } })
    registerActions(nuxt, { module: 'crew', actions: { 'crew.member.approved': { kind: 'change' } } })
    expect(() => registerActions(nuxt, { module: 'teams', actions: { 'crew.member.approved': { kind: 'security' } } })).toThrow(/already registered/)
    expect(() => registerActions(nuxt, { module: 'crew', actions: { approved: { kind: 'change' } } })).toThrow(/invalid action id/)
  })
})

describe('registerActionListener', () => {
  it('keeps listeners in order, resolves relative handlers and refuses duplicates', () => {
    const nuxt = fakeNuxt()
    registerActionListener(nuxt, { name: 'audit-log', handler: '/abs/listener' })
    registerActionListener(nuxt, { name: 'activity', handler: 'server/listener', mode: 'background' })
    expect(nuxt.options._actionListeners).toEqual([
      { name: 'audit-log', handler: '/abs/listener', mode: 'await' },
      { name: 'activity', handler: '/app/server/listener', mode: 'background' },
    ])
    expect(() => registerActionListener(nuxt, { name: 'activity', handler: '/x' })).toThrow(/already registered/)
  })
})

describe('the registry templates', () => {
  it('imports each listener and lists the catalogue and the typed ids', () => {
    const source = recordedActionsTemplate({ actions: catalogue, listeners: [{ name: 'audit-log', handler: '/abs/listener', mode: 'await' }] })
    expect(source).toContain('import listener0 from "/abs/listener"')
    expect(source).toContain('{ name: "audit-log", mode: "await", listener: listener0 }')
    expect(source).toContain('"crew.member.approved": {')
    expect(recordedActionsTypes(catalogue)).toContain('"crew.member.approved": true')
  })
})

describe('buildRecordedAction', () => {
  it('fills in the catalogue entry and the caller, with ids as text', () => {
    const action = buildRecordedAction({ actions: catalogue }, sessionEvent(), 'crew.member.approved', {
      target: { type: 'crew-member', id: 3, label: 'Bar' },
      scopes: [{ type: 'operation', id: 'op_1' }, { type: 'team', id: 9 }],
    })
    expect(action).toMatchObject({
      action: 'crew.member.approved',
      module: 'crew',
      kind: 'change',
      feed: true,
      share: 'subject',
      icon: 'i-lucide-user-check',
      actorId: '7',
      credential: 'session',
      target: { type: 'crew-member', id: '3', label: 'Bar' },
      scopes: [{ type: 'operation', id: 'op_1' }, { type: 'team', id: '9' }],
      data: null,
    })
  })

  it('reads tokens, OAuth and nobody signed in, and the system', () => {
    const build = (event?: H3Event, options = {}) => buildRecordedAction({ actions: catalogue }, event, 'crew.member.approved', {}, options)
    expect(build(sessionEvent({ context: { auth: { kind: 'user-token', user: { id: 1 } } } }))).toMatchObject({ actorId: '1', credential: 'token' })
    expect(build(sessionEvent({ context: { auth: { kind: 'oauth', user: { id: 1 } } } }))).toMatchObject({ actorId: '1', credential: 'oauth' })
    expect(build(sessionEvent({ context: {} }))).toMatchObject({ actorId: null, credential: 'anonymous' })
    expect(build(undefined)).toMatchObject({ actorId: null, credential: 'system' })
    expect(build(sessionEvent(), { system: true })).toMatchObject({ actorId: null, credential: 'system' })
  })

  it('takes kind and module from the input for an action outside the catalogue', () => {
    const action = buildRecordedAction({ actions: catalogue }, undefined, 'legacy.thing.done', { kind: 'download', module: 'legacy', actorId: 4 })
    expect(action).toMatchObject({ module: 'legacy', kind: 'download', feed: false, share: 'subject', labelKey: 'audit.actions.legacy.thing.done', actorId: '4' })
  })
})

describe('dispatchRecordedAction', () => {
  it('runs await listeners in order and answers what they returned', async () => {
    const calls: string[] = []
    const registry: RecordedActionsRegistry = {
      actions: catalogue,
      listeners: [
        { name: 'first', mode: 'await', listener: defineActionListener(async () => {
          calls.push('first')
          return 'one'
        }) },
        { name: 'second', mode: 'await', listener: defineActionListener(() => { calls.push('second') }) },
      ],
    }
    const result = await dispatchRecordedAction(registry, sessionEvent(), 'crew.member.approved')
    expect(calls).toEqual(['first', 'second'])
    expect(result.results).toEqual({ first: 'one', second: undefined })
  })

  it('hands background listeners to event.waitUntil, and awaits them without an event', async () => {
    let finished = false
    const listener = defineActionListener(async () => {
      await new Promise(resolve => setTimeout(resolve, 5))
      finished = true
    })
    const registry: RecordedActionsRegistry = { actions: catalogue, listeners: [{ name: 'feed', mode: 'background', listener }] }
    const waitUntil = vi.fn()
    await dispatchRecordedAction(registry, sessionEvent({ waitUntil }), 'crew.member.approved')
    expect(waitUntil).toHaveBeenCalledTimes(1)
    expect(finished).toBe(false)
    await waitUntil.mock.calls[0]![0]
    expect(finished).toBe(true)

    finished = false
    await dispatchRecordedAction(registry, undefined, 'crew.member.approved')
    expect(finished).toBe(true)
  })

  it('logs a failing listener and goes on to the next', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const seen: RecordedAction[] = []
    const registry: RecordedActionsRegistry = {
      actions: catalogue,
      listeners: [
        { name: 'broken', mode: 'await', listener: () => { throw new Error('boom') } },
        { name: 'background', mode: 'background', listener: async () => { throw new Error('later') } },
        { name: 'ok', mode: 'await', listener: (action) => { seen.push(action) } },
      ],
    }
    await expect(dispatchRecordedAction(registry, undefined, 'crew.member.approved')).resolves.toBeTruthy()
    expect(seen).toHaveLength(1)
    expect(error).toHaveBeenCalledTimes(2)
    expect(error.mock.calls[0]![0]).toContain('"broken" listener failed for "crew.member.approved"')
  })

  it('logs the ids to the console without listeners, never the data', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    await dispatchRecordedAction({ actions: catalogue, listeners: [] }, sessionEvent(), 'crew.member.approved', {
      target: { type: 'crew-member', id: 3, label: 'Someone' },
      scopes: [{ type: 'operation', id: 'op_1' }],
      data: { email: 'person@example.com' },
    })
    expect(info).toHaveBeenCalledWith('[actions] crew.member.approved', {
      actor: '7',
      target: { type: 'crew-member', id: '3' },
      scopes: [{ type: 'operation', id: 'op_1' }],
    })
  })

  it('warns once in dev about an action outside the catalogue', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'info').mockImplementation(() => {})
    await dispatchRecordedAction({ actions: catalogue, listeners: [] }, undefined, 'nowhere.thing.done', {}, { dev: true })
    await dispatchRecordedAction({ actions: catalogue, listeners: [] }, undefined, 'nowhere.thing.done', {}, { dev: true })
    expect(warn).toHaveBeenCalledTimes(1)
  })
})

describe('fillRecordPath', () => {
  it('fills the id into a page pattern, with a matcher and a query, and answers null without a page', () => {
    expect(fillRecordPath('/admin/forms/:id', 'frm_1')).toBe('/admin/forms/frm_1')
    expect(fillRecordPath('/admin/users/:id(\\d+)', 4, { tab: 'roles' })).toBe('/admin/users/4?tab=roles')
    expect(fillRecordPath(undefined, 4)).toBeNull()
  })
})
