import { describe, expect, it } from 'vitest'
import { matchArea } from '../../src/runtime/utils/areas'

const areas = [
  { id: 'dashboard', to: '/dashboard' },
  { id: 'account', to: '/account' },
  { id: 'admin', to: '/admin' },
]

describe('matchArea', () => {
  it('matches an area on its own path and below it', () => {
    expect(matchArea(areas, '/account')?.id).toBe('account')
    expect(matchArea(areas, '/account/profile')?.id).toBe('account')
    expect(matchArea(areas, '/admin/users/4')?.id).toBe('admin')
  })

  it('does not match a path that only starts with the same letters', () => {
    expect(matchArea(areas, '/accounting')).toBeUndefined()
  })

  it('picks the longest area when areas are nested', () => {
    const nested = [...areas, { id: 'billing', to: '/account/billing' }]
    expect(matchArea(nested, '/account/billing/invoices')?.id).toBe('billing')
    expect(matchArea(nested, '/account/security')?.id).toBe('account')
  })

  it('matches nothing outside every area, and `/` only on itself', () => {
    expect(matchArea(areas, '/events')).toBeUndefined()
    expect(matchArea([{ id: 'home', to: '/' }], '/events')).toBeUndefined()
    expect(matchArea([{ id: 'home', to: '/' }], '/')?.id).toBe('home')
  })
})
