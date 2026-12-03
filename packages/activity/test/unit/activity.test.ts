import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { H3Event } from 'h3'
import type { RecordedAction } from '@frigear-nu/module-kit/server'

// The database and Nitro's auto-imports stand in for the server: inserts are kept, selects answer `state.rows`.
const state = vi.hoisted(() => ({ inserted: [] as Array<{ table: unknown, values: unknown }> }))
vi.mock('@nuxthub/db', () => {
  const schema = {
    activityEntries: { id: 'id', createdAt: 'createdAt' },
    activityScopes: { entryId: 'entryId', scopeType: 'scopeType', scopeId: 'scopeId' },
  }
  return {
    schema,
    db: { insert: (table: unknown) => ({ values: async (values: unknown) => { state.inserted.push({ table, values }) } }) },
  }
})

const { activityCursorOf, activityScopesOf, activityStore, parseActivityCursor, toActivityItemDto } = await import('../../src/runtime/server/utils/activity')

const action = (overrides: Partial<RecordedAction> = {}): RecordedAction => ({
  action: 'crew.member.approved',
  module: 'crew',
  kind: 'change',
  feed: true,
  share: 'subject',
  icon: null,
  labelKey: 'audit.actions.crew.member.approved',
  actorId: '7',
  credential: 'session',
  target: { type: 'crew-member', id: 'tmm_1', label: 'Bar', path: '/admin/operations/op_1?tab=crew' },
  scopes: [{ type: 'operation', id: 'op_1' }, { type: 'team', id: '3' }, { type: 'team', id: '3' }, { type: 'user', id: '9' }],
  data: { email: 'never@stored.test' },
  at: new Date('2026-12-03T12:00:00.000Z'),
  ...overrides,
})

const callHook = vi.fn()
beforeEach(() => {
  state.inserted = []
  callHook.mockReset()
  vi.stubGlobal('useNitroApp', () => ({ hooks: { callHook } }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('activityStore', () => {
  it('stores a feed action with its target label and only the people it was about, never its data', async () => {
    const id = await activityStore(action())
    expect(id).toMatch(/^act_/)
    const [entry, scopes] = state.inserted
    expect(entry!.values).toEqual({
      id,
      action: 'crew.member.approved',
      module: 'crew',
      actorId: '7',
      targetType: 'crew-member',
      targetId: 'tmm_1',
      targetLabel: 'Bar',
      targetPath: '/admin/operations/op_1?tab=crew',
      createdAt: new Date('2026-12-03T12:00:00.000Z'),
    })
    expect(scopes!.values).toEqual([{ entryId: id, scopeType: 'user', scopeId: '9' }])
    expect(JSON.stringify(state.inserted)).not.toContain('never@stored.test')
  })

  it('keeps every scope once of an action shared with the group', async () => {
    const id = await activityStore(action({ share: 'group' }))
    expect(state.inserted[1]!.values).toEqual([
      { entryId: id, scopeType: 'operation', scopeId: 'op_1' },
      { entryId: id, scopeType: 'team', scopeId: '3' },
      { entryId: id, scopeType: 'user', scopeId: '9' },
    ])
  })

  it('leaves out actions not catalogued for the feed', async () => {
    expect(await activityStore(action({ feed: false }))).toBeNull()
    expect(state.inserted).toEqual([])
  })
})

describe('activityScopesOf', () => {
  const event = {} as H3Event

  it('collects what the providers add, plus the user themself', async () => {
    callHook.mockImplementation(async (_name: string, ctx: { scopes: Set<string> }) => {
      ctx.scopes.add('team:3')
      ctx.scopes.add('operation:op_1')
    })
    expect([...await activityScopesOf(event, { id: 7 })].sort()).toEqual(['operation:op_1', 'team:3', 'user:7'])
    expect(callHook).toHaveBeenCalledWith('activity:scopes:resolve', expect.objectContaining({ event, user: { id: 7 } }))
  })

  it('fails closed: a failing hook leaves only the user\'s own scope', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    callHook.mockImplementation(async (_name: string, ctx: { scopes: Set<string> }) => {
      ctx.scopes.add('team:3')
      throw new Error('teams is down')
    })
    expect([...await activityScopesOf(event, { id: 7 })]).toEqual(['user:7'])
  })
})

describe('the feed DTO and cursor', () => {
  const row = (id: string, minute: number) => ({ id, action: 'crew.member.approved', module: 'crew', actorId: '7', targetType: 'crew-member', targetId: id, targetLabel: 'Bar', targetPath: null, createdAt: new Date(Date.UTC(2026, 11, 3, 12, minute)) })

  it('takes the icon and label from the catalogue, and drops the target of a group', () => {
    const actors = new Map([['7', { id: 7, name: 'Kari' }]])
    expect(toActivityItemDto({ entries: [row('b', 2)] }, actors)).toMatchObject({
      id: 'b',
      icon: 'i-lucide-user-check',
      labelKey: 'audit.actions.crew.member.approved',
      actor: { id: 7, name: 'Kari' },
      target: { type: 'crew-member', id: 'b', label: 'Bar', path: null },
      aboutLabelKey: null,
      count: 1,
    })
    expect(toActivityItemDto({ entries: [row('b', 2)] }, actors, new Set(['b']))).toMatchObject({
      labelKey: 'audit.actions.crew.member.approved',
      aboutLabelKey: 'audit.about.crew.member.approved',
    })
    // A member's own feed leaves the actor out altogether.
    expect(toActivityItemDto({ entries: [row('b', 2)] }, null, new Set(['b']))).not.toHaveProperty('actor')
    expect(toActivityItemDto({ entries: [row('b', 2), row('a', 1)] }, actors)).toMatchObject({
      target: null,
      count: 2,
      createdAt: '2026-12-03T12:02:00.000Z',
      since: '2026-12-03T12:01:00.000Z',
    })
  })

  it('round-trips the cursor and refuses anything else', () => {
    const cursor = activityCursorOf({ id: 'act_1.x', createdAt: new Date(1000) })
    expect(parseActivityCursor(cursor)).toEqual({ id: 'act_1.x', createdAt: new Date(1000) })
    expect(parseActivityCursor('nonsense')).toBeNull()
    expect(parseActivityCursor('12.')).toBeNull()
    expect(parseActivityCursor(undefined)).toBeNull()
  })
})
