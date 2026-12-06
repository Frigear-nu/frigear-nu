import { describe, expect, it } from 'vitest'
import { iconTintClass } from '../../src/runtime/utils/surface'

describe('iconTintClass', () => {
  it('tints in the primary colour by default', () => {
    expect(iconTintClass()).toBe('bg-primary/10 ring-primary/25 text-primary')
  })

  it('takes every semantic colour, and a muted neutral', () => {
    expect(iconTintClass('warning')).toBe('bg-warning/10 ring-warning/25 text-warning')
    expect(iconTintClass('neutral')).toBe('bg-elevated ring-default text-muted')
  })
})
