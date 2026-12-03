import { describe, expect, it, vi } from 'vitest'
import { collectAdminAttention } from '../../src/runtime/server/attention'
import type { AdminAttentionCheck } from '../../src/runtime/server/attention'
import { adminAttentionTemplate, extendAdminAttention, getAdminAttention } from '../../src/runtime/utils/attention'
import type { Nuxt } from '@nuxt/schema'

type Event = { user: string }
const event: Event = { user: 'staff' }

const check = (id: string, handler: AdminAttentionCheck<Event>['handler'], extra: Partial<AdminAttentionCheck<Event>> = {}): AdminAttentionCheck<Event> => ({
  id,
  label: id,
  permission: `${id}:manage`,
  handler,
  ...extra,
})

describe('collectAdminAttention', () => {
  it('answers the checks in order, with the severity defaulting to warning', async () => {
    const items = await collectAdminAttention(event, [
      check('crew', () => 3, { severity: 'info', icon: 'i-lucide-user', to: '/admin/crew', labelKey: 'crew.admin.attention' }),
      check('inbox', async () => 0),
    ], () => true)
    expect(items).toEqual([
      { id: 'crew', label: 'crew', labelKey: 'crew.admin.attention', icon: 'i-lucide-user', severity: 'info', count: 3, to: '/admin/crew' },
      { id: 'inbox', label: 'inbox', severity: 'warning', count: 0 },
    ])
  })

  it('leaves out checks whose permission the caller lacks, without running them', async () => {
    const handler = vi.fn(() => 5)
    const items = await collectAdminAttention(event, [check('shifts', handler), check('forms', () => 1)], permission => permission !== 'shifts:manage')
    expect(items.map(item => item.id)).toEqual(['forms'])
    expect(handler).not.toHaveBeenCalled()
  })

  it('passes the event to the handler and takes its link over the registered one', async () => {
    const handler = vi.fn((_event: Event) => ({ count: 2, to: '/admin/operations/op_1?tab=crew&status=applied' }))
    const [item] = await collectAdminAttention(event, [check('crew', handler, { to: '/admin/operations' })], () => true)
    expect(handler).toHaveBeenCalledWith(event)
    expect(item).toMatchObject({ count: 2, to: '/admin/operations/op_1?tab=crew&status=applied' })
  })

  it('leaves out a check that answers null or is refused, and marks one that fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const items = await collectAdminAttention(event, [
      check('none', () => null),
      check('refused', () => {
        throw Object.assign(new Error('Forbidden'), { statusCode: 403 })
      }),
      check('broken', async () => {
        throw new Error('database is down')
      }),
    ], () => true)
    expect(items).toEqual([{ id: 'broken', label: 'broken', severity: 'warning', count: 0, error: true }])
    expect(error).toHaveBeenCalledOnce()
    error.mockRestore()
  })

  it('clamps counts to whole numbers from zero', async () => {
    const items = await collectAdminAttention(event, [check('a', () => -2), check('b', () => 2.7)], () => true)
    expect(items.map(item => item.count)).toEqual([0, 2])
  })
})

describe('extendAdminAttention', () => {
  const fakeNuxt = () => ({ options: { rootDir: '/app' } }) as unknown as Nuxt

  it('collects checks by id, in order, with handlers resolved against the root', () => {
    const nuxt = fakeNuxt()
    extendAdminAttention(nuxt, [
      { id: 'b', label: 'B', permission: 'b:manage', handler: '/abs/b.ts', order: 20 },
      { id: 'a', label: 'A', permission: 'a:manage', handler: './server/a', order: 10 },
    ])
    extendAdminAttention(nuxt, { id: 'b', label: 'B again', permission: 'b:manage', handler: '/abs/b2.ts', order: 5 })
    expect(getAdminAttention(nuxt).map(item => [item.id, item.label, item.handler])).toEqual([
      ['b', 'B again', '/abs/b2.ts'],
      ['a', 'A', '/app/server/a'],
    ])
  })

  it('refuses a check without a handler or permission', () => {
    expect(() => extendAdminAttention(fakeNuxt(), { id: 'x', label: 'X', handler: '/x.ts' } as never)).toThrow(/permission/)
  })

  it('writes a registry that imports every handler', () => {
    const source = adminAttentionTemplate([{ id: 'a', label: 'A', permission: 'a:manage', handler: '/abs/a.ts' }])
    expect(source).toContain('import handler0 from "/abs/a.ts"')
    expect(source).toContain('{ ...{"id":"a","label":"A","permission":"a:manage"}, handler: handler0 }')
  })
})
