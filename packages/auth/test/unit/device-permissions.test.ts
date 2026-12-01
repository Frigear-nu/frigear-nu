import { describe, expect, it } from 'vitest'
import {
  compileRoles,
  createPermissionRegistry,
  decide,
  expandScopes,
  isKnownScope,
  precheck,
  rolePermissions,
  validateNamedScopes,
} from '../../src/runtime/utils/permissions'
import type { DecisionPrincipal, PermissionDefinition } from '../../src/runtime/utils/permissions'

const definitions: PermissionDefinition[] = [
  { name: 'events:read', implicit: true },
  { name: 'events:update' },
  { name: 'account:delete', sessionOnly: true },
  { name: 'gateway:device', device: true },
  { name: 'gateway:other', device: true },
]

const { value: registry, errors } = createPermissionRegistry(definitions)

const device = (permissions: string[]): DecisionPrincipal => ({ kind: 'device', permissions })
const session: DecisionPrincipal = { kind: 'session' }

describe('device permissions', () => {
  it('register as sensitive device permissions', () => {
    expect(errors).toEqual([])
    expect(registry.permissions['gateway:device']).toMatchObject({ device: true, sensitive: true, sessionOnly: false })
    expect(registry.permissions['events:update']!.device).toBe(false)
  })

  it('reject definitions that would let a user hold one', () => {
    const invalid = (definition: Omit<PermissionDefinition, 'name'>) =>
      createPermissionRegistry([{ name: 'gateway:device', device: true, ...definition }]).errors
    expect(invalid({ sessionOnly: true })).toHaveLength(1)
    expect(invalid({ implicit: true })).toHaveLength(1)
    expect(invalid({ sensitive: false })).toHaveLength(1)
    expect(invalid({ grantTo: ['admin'] })).toHaveLength(1)
    expect(invalid({ aliases: ['gateway:old'] })).toHaveLength(1)
    // Registered twice with a different `device`: a conflict.
    expect(createPermissionRegistry([{ name: 'gateway:device', device: true }, { name: 'gateway:device' }]).errors).toHaveLength(1)
  })

  it('are never granted to a role, and `*` never covers them', () => {
    const named = compileRoles({ roles: { admin: { grant: ['gateway:device'] } }, registry })
    expect(named.errors.join('\n')).toContain('device permission')
    // `gateway:*` covers nothing a role may hold: a build error like any empty wildcard.
    expect(compileRoles({ roles: { admin: { grant: ['gateway:*'] } }, registry }).errors).toHaveLength(1)
    const wildcard = compileRoles({ roles: { admin: { grant: ['*'] } }, registry })
    expect(wildcard.errors).toEqual([])
    const held = rolePermissions(['admin'], wildcard.value, registry)
    expect(decide({ permission: 'gateway:device', registry, principal: session, granted: held })).toMatchObject({ allowed: false, code: 'forbidden' })
    // A role table built without the checks still never hands one to a user.
    expect(rolePermissions(['admin'], { roles: { admin: { name: 'admin', grant: ['gateway:device'], inherit: [], inherited: [] } as never }, defaultRoles: [], autoRoles: [] }, registry))
      .not.toContain('gateway:device')
  })

  it('are never a scope', () => {
    expect(isKnownScope('gateway:device', registry)).toBe(false)
    expect(expandScopes(['*', 'gateway:*', 'gateway:device'], registry)).toEqual(['events:read', 'events:update'])
    expect(validateNamedScopes({ gateway: { name: 'gateway', permissions: ['gateway:device'] } }, registry)).toHaveLength(1)
  })
})

describe('a device principal', () => {
  it('passes its own device permission', () => {
    expect(precheck('gateway:device', registry, device(['gateway:device']))).toBeNull()
    expect(decide({ permission: 'gateway:device', registry, principal: device(['gateway:device']) })).toMatchObject({ allowed: true, via: 'role' })
  })

  it('fails a device permission it does not list', () => {
    expect(decide({ permission: 'gateway:other', registry, principal: device(['gateway:device']) })).toMatchObject({ allowed: false, status: 403, code: 'insufficient_scope' })
  })

  it('fails every user permission, even when listed, implicit or covered by `*`', () => {
    const wide = device(['*', 'gateway:*', 'events:update', 'events:read', 'gateway:device'])
    for (const permission of ['events:read', 'events:update']) {
      expect(decide({ permission, registry, principal: wide, granted: ['*'] })).toMatchObject({ allowed: false, code: 'insufficient_scope', via: 'credential' })
    }
    // A wildcard in its list never reaches a device permission either.
    expect(decide({ permission: 'gateway:other', registry, principal: wide })).toMatchObject({ allowed: false, code: 'insufficient_scope' })
  })

  it('fails sessionOnly permissions', () => {
    expect(decide({ permission: 'account:delete', registry, principal: device(['account:delete']) })).toMatchObject({ allowed: false, code: 'session_required' })
  })

  it('ignores authorization:before', () => {
    expect(decide({ permission: 'gateway:device', registry, principal: device(['gateway:device']), before: ['deny'] })).toMatchObject({ allowed: true })
    expect(decide({ permission: 'gateway:other', registry, principal: device(['gateway:device']), before: ['allow'] })).toMatchObject({ allowed: false })
  })

  it('is never a user on a device permission, whatever the roles or the hook say', () => {
    for (const principal of [session, { kind: 'user-token', permissions: ['gateway:device'] }, { kind: 'oauth', foreign: true, permissions: ['gateway:device'] }] as DecisionPrincipal[]) {
      expect(decide({ permission: 'gateway:device', registry, principal, granted: ['gateway:device'], before: ['allow'] })).toMatchObject({ allowed: false, code: 'forbidden', via: 'credential' })
    }
  })
})
