import { describe, expect, it } from 'vitest'
import { usersTrend } from '../../src/runtime/utils/trend'

describe('usersTrend', () => {
  it('compares with the period before as a rounded percentage', () => {
    expect(usersTrend(15, 10)).toEqual({ direction: 'up', delta: 5, percent: 50 })
    expect(usersTrend(2, 3)).toEqual({ direction: 'down', delta: -1, percent: -33 })
    expect(usersTrend(4, 4)).toEqual({ direction: 'flat', delta: 0, percent: 0 })
  })

  it('has no percentage without a base', () => {
    expect(usersTrend(3, 0)).toEqual({ direction: 'up', delta: 3, percent: null })
    expect(usersTrend(0, 0)).toEqual({ direction: 'flat', delta: 0, percent: null })
  })
})
