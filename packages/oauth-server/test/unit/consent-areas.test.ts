import { describe, expect, it } from 'vitest'
import { consentAreaIcon, groupConsentAreas, humanizeResource } from '../../src/runtime/utils/consent-areas'

const group = (...scopes: (string | { name: string, service?: string })[]) =>
  groupConsentAreas(scopes.map(scope => typeof scope === 'string' ? { name: scope } : scope))
    .map(area => [area.key, area.scopes.map(scope => scope.name)])

describe('groupConsentAreas', () => {
  it('puts the account first and a wildcard last, the rest in the order asked for', () => {
    expect(group('*', 'forms', 'events:read', 'openid', 'forms:manage', 'email')).toEqual([
      ['account', ['openid', 'email']],
      ['resource:forms', ['forms', 'forms:manage']],
      ['resource:events', ['events:read']],
      ['other', ['*']],
    ])
  })

  it('keeps the scopes of a service together, whatever their names', () => {
    expect(group({ name: 'inventory:read', service: 'Inventory' }, 'events:read', { name: 'stock', service: 'Inventory' })).toEqual([
      ['service:Inventory', ['inventory:read', 'stock']],
      ['resource:events', ['events:read']],
    ])
  })

  it('takes the resource before the first colon, and none from a bare wildcard', () => {
    expect(group('events:tickets:pii', '*', 'events:*')).toEqual([
      ['resource:events', ['events:tickets:pii', 'events:*']],
      ['other', ['*']],
    ])
  })

  it('has no empty areas', () => {
    expect(group()).toEqual([])
    expect(group('openid')).toEqual([['account', ['openid']]])
  })
})

it('makes a resource readable', () => {
  expect(humanizeResource('help-center')).toBe('Help center')
  expect(humanizeResource('sms')).toBe('Sms')
})

describe('consentAreaIcon', () => {
  it('has an icon for every kind of area, a key for an unknown resource', () => {
    expect(consentAreaIcon({ kind: 'account' })).toBe('i-lucide-user-round')
    expect(consentAreaIcon({ kind: 'service', name: 'events' })).toBe('i-lucide-plug')
    expect(consentAreaIcon({ kind: 'resource', name: 'events' })).toBe('i-lucide-calendar-days')
    expect(consentAreaIcon({ kind: 'resource', name: 'vouchers' })).toBe('i-lucide-key-round')
    expect(consentAreaIcon({ kind: 'other' })).toBe('i-lucide-key-round')
  })
})
