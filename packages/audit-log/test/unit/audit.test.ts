import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { H3Event } from 'h3'

// The database and Nitro's auto-imports stand in for the server: `insert` fails or answers the row it was given.
const state = vi.hoisted(() => ({ fail: false, inserted: [] as Record<string, unknown>[] }))
vi.mock('@nuxthub/db', () => ({
  schema: { auditLog: {} },
  db: {
    insert: () => ({
      values: (row: Record<string, unknown>) => ({
        returning: async () => {
          if (state.fail) throw new Error('database is down')
          const stored = { createdAt: new Date('2026-12-01T10:00:00.000Z'), ...row }
          state.inserted.push(stored)
          return [stored]
        },
      }),
    }),
  },
}))

const { auditCallerOf, auditExportFilters, recordAudit, recordDownload, recordSystemAudit, toAuditEntryDto } = await import('../../src/runtime/server/utils/audit')
const { auditDateRange } = await import('../../src/runtime/server/utils/audit-schemas')
const { default: listener } = await import('../../src/runtime/server/listener')
const { dispatchRecordedAction } = await import('@frigear-nu/module-kit/server')

// `recordAction` / `recordSystemAction` are module-kit's auto-imports: the same dispatch, with the log as its only listener.
const registry = { actions: {}, listeners: [{ name: 'audit-log', mode: 'await' as const, listener }] }

let event = { context: {} } as H3Event
const callHook = vi.fn()

beforeEach(() => {
  state.fail = false
  state.inserted = []
  event = { context: {} } as H3Event
  callHook.mockReset()
  vi.stubGlobal('recordAction', (request: H3Event, action: string, input: object) => dispatchRecordedAction(registry, request, action, input))
  vi.stubGlobal('recordSystemAction', (action: string, input: object) => dispatchRecordedAction(registry, undefined, action, input, { system: true }))
  vi.stubGlobal('useNitroApp', () => ({ hooks: { callHook } }))
  vi.stubGlobal('getAuth', async () => ({ kind: 'user-token', user: { id: '7' }, scopes: [] }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('recordAudit', () => {
  it('stores the caller and how they called, and calls the hook', async () => {
    const entry = await recordAudit(event, { action: 'teams.member.removed', kind: 'change', module: 'teams', target: { type: 'team', id: 4 } })
    expect(entry).toMatchObject({ action: 'teams.member.removed', kind: 'change', module: 'teams', actorId: '7', credential: 'token', targetType: 'team', targetId: '4', data: null, createdAt: '2026-12-01T10:00:00.000Z' })
    expect(String(state.inserted[0]!.id)).toMatch(/^aud_[0-9a-f]{32}$/)
    expect(callHook).toHaveBeenCalledWith('audit:recorded', { entry })
  })

  it('never fails the request: a failed write is logged and answers null', async () => {
    state.fail = true
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(recordAudit(event, { action: 'teams.member.removed', kind: 'change', module: 'teams' })).resolves.toBeNull()
    expect(log).toHaveBeenCalledOnce()
    expect(callHook).not.toHaveBeenCalled()
  })

  it('swallows a failing auth lookup and a failing hook listener', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('getAuth', async () => {
      throw new Error('no session store')
    })
    // The action happened: it is recorded without an actor.
    await expect(recordAudit(event, { action: 'a.b.c', kind: 'other', module: 'x' })).resolves.toMatchObject({ actorId: null, credential: 'anonymous' })

    vi.stubGlobal('getAuth', async () => null)
    callHook.mockRejectedValueOnce(new Error('listener broke'))
    const entry = await recordAudit({ context: {} } as H3Event, { action: 'a.b.c', kind: 'other', module: 'x' })
    expect(entry).toMatchObject({ actorId: null, credential: 'anonymous' })
    expect(log).toHaveBeenCalledTimes(2)
  })

  it('takes an explicit actor', async () => {
    expect(await recordAudit(event, { action: 'auth.signed-in', kind: 'security', module: 'auth', actorId: 12 })).toMatchObject({ actorId: '12', credential: 'token' })
    expect(await recordAudit(event, { action: 'auth.signed-in', kind: 'security', module: 'auth', actorId: null })).toMatchObject({ actorId: null })
  })
})

describe('recordSystemAudit and recordDownload', () => {
  it('records the system without a request', async () => {
    const getAuth = vi.fn()
    vi.stubGlobal('getAuth', getAuth)
    expect(await recordSystemAudit({ action: 'audit.pruned', kind: 'change', module: 'audit-log', data: { count: 3 } })).toMatchObject({ actorId: null, credential: 'system', data: { count: 3 } })
    expect(getAuth).not.toHaveBeenCalled()
  })

  it('gives every download the same shape', async () => {
    const entry = await recordDownload(event, { action: 'subscriptions.members.exported', module: 'subscriptions', format: 'csv', rowCount: 3, filters: { plan: 'member' } })
    expect(entry).toMatchObject({ kind: 'download', data: { format: 'csv', rowCount: 3, filters: { plan: 'member' } } })
    expect((await recordDownload(event, { action: 'x.y.exported', module: 'x', format: 'pdf', rowCount: 0 }))!.data).toEqual({ format: 'pdf', rowCount: 0, filters: {} })
  })
})

describe('auditCallerOf', () => {
  it('maps each principal kind to a credential', async () => {
    for (const [kind, credential] of [['session', 'session'], ['user-token', 'token'], ['oauth', 'oauth']] as const) {
      vi.stubGlobal('getAuth', async () => ({ kind, user: { id: 3 }, scopes: [] }))
      expect(await auditCallerOf({ context: {} } as H3Event)).toEqual({ actorId: '3', credential })
    }
    expect(await auditCallerOf(undefined)).toEqual({ actorId: null, credential: 'system' })
  })
})

describe('toAuditEntryDto', () => {
  it('copies the allowlisted fields with an ISO date', () => {
    const row = {
      id: 'aud_1',
      action: 'a.b.c',
      kind: 'download',
      module: 'x',
      actorId: '5',
      credential: 'session',
      targetType: null,
      targetId: null,
      data: { rowCount: 1 },
      createdAt: new Date('2026-01-02T03:04:05.000Z'),
      extra: 'never sent',
    }
    expect(toAuditEntryDto(row, { id: 5, name: 'Kari' })).toEqual({
      id: 'aud_1',
      action: 'a.b.c',
      kind: 'download',
      module: 'x',
      actorId: '5',
      actor: { id: 5, name: 'Kari' },
      credential: 'session',
      targetType: null,
      targetId: null,
      data: { rowCount: 1 },
      createdAt: '2026-01-02T03:04:05.000Z',
    })
    expect(toAuditEntryDto({ ...row, actorId: null, data: null }).actor).toBeNull()
  })
})

describe('query helpers', () => {
  it('keeps the search term out of what an export records', () => {
    expect(auditExportFilters({ q: 'kari@example.com', module: 'x', kind: undefined })).toEqual({ module: 'x', searched: true })
    expect(auditExportFilters({})).toEqual({})
  })

  it('reads a bare `to` date as the whole day', () => {
    expect(auditDateRange({ from: '2026-12-01', to: '2026-12-01' })).toEqual({ from: new Date('2026-12-01T00:00:00.000Z'), before: new Date('2026-12-02T00:00:00.000Z') })
    expect(auditDateRange({ to: '2026-12-01T10:00:00.000Z' }).before).toEqual(new Date('2026-12-01T10:00:00.001Z'))
    expect(auditDateRange({})).toEqual({ from: undefined, before: undefined })
  })
})
