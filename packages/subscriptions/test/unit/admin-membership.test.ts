import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { H3Event } from 'h3'
import { createPermissionRegistry, expandHeld } from '@frigear-nu/auth/utils'

const registry = createPermissionRegistry([
  { name: 'users:read' },
  { name: 'subscriptions:manage', sessionOnly: true },
  { name: 'member-area:view' },
  { name: 'users:pii', sensitive: true },
  // No user ever holds a device permission: the top role is judged without it.
  { name: 'phones:device', device: true },
]).value

vi.mock('@nuxthub/db', () => ({ db: {}, schema: {} }))
vi.mock('#auth/permissions', () => ({ registry }))
vi.mock('#auth/roles', () => ({
  table: { roles: { member: { name: 'member', permissions: ['member-area:view'], requirements: { subscription: '*' } } } },
}))

const grants: Record<string, string[]> = {
  admin: ['*', 'users:pii'],
  manager: ['users:read', 'subscriptions:manage', 'member-area:view'],
}
vi.stubGlobal('getUserGrants', async (_event: unknown, user: { id: string }) => grants[user.id] ?? [])
vi.stubGlobal('getUserPermissions', async (_event: unknown, user: { id: string }) => expandHeld(grants[user.id] ?? [], registry))
vi.stubGlobal('subjectAllowed', async () => false)
afterAll(() => vi.unstubAllGlobals())

const { assertSubscriptionsGrantAllowed } = await import('../../src/runtime/server/utils/admin-membership')

const event = {} as H3Event
const user = (id: string) => ({ id, email: `${id}@example.com`, name: id })

describe('assertSubscriptionsGrantAllowed', () => {
  beforeEach(() => vi.clearAllMocks())

  it('lets the top role give themselves a membership', async () => {
    await expect(assertSubscriptionsGrantAllowed(event, user('admin'), 'admin' as unknown as number, 'member')).resolves.toBeUndefined()
  })

  it('refuses a lower role a membership of their own', async () => {
    await expect(assertSubscriptionsGrantAllowed(event, user('manager'), 'manager' as unknown as number, 'member'))
      .rejects.toMatchObject({ statusCode: 403, message: 'You cannot give yourself a membership.' })
  })

  it('lets a lower role give someone else a membership they hold the permissions of', async () => {
    await expect(assertSubscriptionsGrantAllowed(event, user('manager'), 42, 'member')).resolves.toBeUndefined()
  })
})
