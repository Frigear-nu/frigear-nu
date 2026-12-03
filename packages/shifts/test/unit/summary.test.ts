import { describe, expect, it } from 'vitest'
import { shiftsAdminSummaryLink, shiftsAdminSummaryOf, shiftsNeeded } from '../../src/runtime/utils/summary'

const shift = (operationId: string, filled: number, capacity: number | null, maxPerShift: number | null = null, minPerShift: number | null = null) =>
  ({ operationId, capacity, maxPerShift, minPerShift, filled })

describe('shiftsNeeded', () => {
  it('is the capacity, else the schedule maximum, else its minimum', () => {
    expect(shiftsNeeded({ capacity: 4 }, { maxPerShift: 6, minPerShift: 2 })).toBe(4)
    expect(shiftsNeeded({ capacity: null }, { maxPerShift: 6, minPerShift: 2 })).toBe(6)
    expect(shiftsNeeded({ capacity: null }, { maxPerShift: null, minPerShift: 2 })).toBe(2)
    expect(shiftsNeeded({ capacity: null }, { maxPerShift: null, minPerShift: null })).toBeNull()
  })
})

describe('shiftsAdminSummaryOf', () => {
  it('counts swaps by kind and the shifts short of people, per operation', () => {
    const summary = shiftsAdminSummaryOf([
      { operationId: 'op_a', status: 'open', value: 2 },
      { operationId: 'op_a', status: 'offered', value: 1 },
      { operationId: 'op_b', status: 'pending_approval', value: 3 },
      { operationId: 'op_b', status: 'completed', value: 9 },
    ], [
      shift('op_a', 2, 4),
      shift('op_a', 4, 4),
      shift('op_b', 0, null, null, 1),
      // Unlimited, no minimum: never unfilled.
      shift('op_c', 0, null),
    ])
    expect(summary).toEqual({
      openSwaps: 3,
      pendingApproval: 3,
      unfilled: 2,
      days: 7,
      operations: [
        { id: 'op_b', openSwaps: 0, pendingApproval: 3, unfilled: 1 },
        { id: 'op_a', openSwaps: 3, pendingApproval: 0, unfilled: 1 },
      ],
    })
  })

  it('links to the one operation\'s Shifts tab, else the operations list', () => {
    const pages = { admin: '/admin/operations', adminOperation: '/admin/operations/:id' }
    const summary = shiftsAdminSummaryOf([{ operationId: 'op_a', status: 'open', value: 1 }], [shift('op_a', 0, 1), shift('op_b', 0, 1)])
    expect(shiftsAdminSummaryLink(summary, 'openSwaps', pages)).toBe('/admin/operations/op_a?tab=shifts')
    expect(shiftsAdminSummaryLink(summary, 'unfilled', pages)).toBe('/admin/operations')
    expect(shiftsAdminSummaryLink(summary, 'pendingApproval', undefined)).toBeUndefined()
  })
})
