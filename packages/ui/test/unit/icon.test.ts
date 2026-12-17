import { describe, expect, it } from 'vitest'
import { normalizeIconName, parseIconId, suggestedIcons, toStoredIcon } from '../../src/runtime/shared/icon'

describe('icon helpers', () => {
  it('reads icon ids in every written form', () => {
    expect(parseIconId('lucide:star')).toEqual({ prefix: 'lucide', name: 'star' })
    expect(parseIconId('i-lucide:map-pin')).toEqual({ prefix: 'lucide', name: 'map-pin' })
    expect(parseIconId('i-lucide-map-pin')).toEqual({ prefix: 'lucide', name: 'map-pin' })
    expect(parseIconId(' I-MDI:Home ')).toEqual({ prefix: 'mdi', name: 'home' })
    expect(parseIconId('i-material-symbols-light-home')).toEqual({ prefix: 'material-symbols-light', name: 'home' })
    expect(parseIconId('i-material-symbols-home')).toEqual({ prefix: 'material-symbols', name: 'home' })
  })

  it('treats bare words as search terms', () => {
    expect(parseIconId('calendar')).toBeNull()
    expect(parseIconId('map-pin')).toBeNull()
    expect(parseIconId('')).toBeNull()
    expect(parseIconId(undefined)).toBeNull()
    expect(parseIconId('i-')).toBeNull()
    expect(parseIconId('lucide:')).toBeNull()
    expect(parseIconId('a b:c')).toBeNull()
  })

  it('stores icons as i-<collection>:<name>', () => {
    expect(toStoredIcon('lucide:star')).toBe('i-lucide:star')
    expect(toStoredIcon({ prefix: 'mdi', name: 'home' })).toBe('i-mdi:home')
  })

  it('normalizes hyphenated collections for rendering only', () => {
    expect(normalizeIconName('i-material-symbols-home')).toBe('i-material-symbols:home')
    expect(normalizeIconName('i-lucide-star')).toBe('i-lucide-star')
    expect(normalizeIconName('i-lucide:star')).toBe('i-lucide:star')
    expect(normalizeIconName('star')).toBe('star')
  })

  it('limits suggestions to the allowed collections', () => {
    expect(suggestedIcons('all').length).toBeGreaterThan(20)
    expect(suggestedIcons(['lucide'])).toEqual(suggestedIcons('all'))
    expect(suggestedIcons(['mdi'])).toEqual([])
  })
})
