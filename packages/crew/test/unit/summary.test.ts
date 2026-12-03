import { describe, expect, it } from 'vitest'
import { crewAdminSummaryLink, crewAdminSummaryOf } from '../../src/runtime/utils/summary'

describe('crewAdminSummaryOf', () => {
  it('totals the applications and waiting lists per operation, busiest first', () => {
    const summary = crewAdminSummaryOf([
      { operationId: 'op_b', status: 'waitlisted', value: 4 },
      { operationId: 'op_a', status: 'applied', value: 2 },
      { operationId: 'op_b', status: 'applied', value: 5 },
      { operationId: 'op_c', status: 'waitlisted', value: 1 },
      // Not counted: another status, no operation.
      { operationId: 'op_a', status: 'approved', value: 9 },
      { operationId: null, status: 'applied', value: 3 },
    ])
    expect(summary).toEqual({
      applied: 7,
      waitlisted: 5,
      operations: [
        { id: 'op_b', applied: 5, waitlisted: 4 },
        { id: 'op_a', applied: 2, waitlisted: 0 },
        { id: 'op_c', applied: 0, waitlisted: 1 },
      ],
    })
  })

  it('is all zeros without rows', () => {
    expect(crewAdminSummaryOf([])).toEqual({ applied: 0, waitlisted: 0, operations: [] })
  })
})

describe('crewAdminSummaryLink', () => {
  const pages = { admin: '/admin/operations', adminOperation: '/admin/operations/:id' }
  const summary = crewAdminSummaryOf([
    { operationId: 'op 1', status: 'applied', value: 2 },
    { operationId: 'op_2', status: 'waitlisted', value: 1 },
    { operationId: 'op_3', status: 'waitlisted', value: 1 },
  ])

  it('links to the crew tab of the one operation, filtered to the status', () => {
    expect(crewAdminSummaryLink(summary, 'applied', pages)).toBe('/admin/operations/op%201?tab=crew&status=applied')
  })

  it('links to the operations list when several operations have some', () => {
    expect(crewAdminSummaryLink(summary, 'waitlisted', pages)).toBe('/admin/operations')
  })

  it('has no link without the operation admin pages', () => {
    expect(crewAdminSummaryLink(summary, 'applied', undefined)).toBeUndefined()
  })
})
