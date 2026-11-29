import { describe, expect, it } from 'vitest'
import { DASHBOARD_LIMITS, dashboardLayoutSchema } from '../../src/runtime/preferences'

const layout = (note: string) => ({ order: [], hidden: [], collapsed: [], settings: { notes: { note } } })
// The JSON around the note: {"notes":{"note":""}}
const overhead = JSON.stringify({ notes: { note: '' } }).length

describe('dashboard layout settings limit', () => {
  it('counts ASCII settings up to the limit', () => {
    expect(dashboardLayoutSchema.safeParse(layout('a'.repeat(DASHBOARD_LIMITS.settingsBytes - overhead))).success).toBe(true)
    expect(dashboardLayoutSchema.safeParse(layout('a'.repeat(DASHBOARD_LIMITS.settingsBytes - overhead + 1))).success).toBe(false)
  })

  it('counts bytes, not characters', () => {
    // 400 characters of "ø" are 800 bytes in UTF-8; 600 are 1200 bytes, past the limit though only 600 characters.
    expect(dashboardLayoutSchema.safeParse(layout('ø'.repeat(400))).success).toBe(true)
    expect(dashboardLayoutSchema.safeParse(layout('ø'.repeat(600))).success).toBe(false)
  })
})

describe('dashboard layout sizes', () => {
  const base = { order: [], hidden: [], collapsed: [] }

  it('accepts a layout without sizes, and sizes of whole columns and rows 1-4', () => {
    expect(dashboardLayoutSchema.safeParse(base).success).toBe(true)
    expect(dashboardLayoutSchema.safeParse({ ...base, sizes: { a: { cols: 4, rows: 1 }, b: { rows: 2 }, c: {} } }).success).toBe(true)
  })

  it('refuses sizes out of range, fractions, unknown keys and too many items', () => {
    for (const size of [{ cols: 0 }, { cols: 5 }, { rows: 1.5 }, { rows: '2' }, { cols: 2, w: 2 }]) {
      expect(dashboardLayoutSchema.safeParse({ ...base, sizes: { a: size } }).success, JSON.stringify(size)).toBe(false)
    }
    const many = Object.fromEntries(Array.from({ length: DASHBOARD_LIMITS.idsPerList + 1 }, (_, index) => [`i${index}`, { cols: 1 }]))
    expect(dashboardLayoutSchema.safeParse({ ...base, sizes: many }).success).toBe(false)
  })
})
