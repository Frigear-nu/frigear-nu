import { describe, expect, it } from 'vitest'
import { formsFailedLink, formsTrend } from '../../src/runtime/utils/summary'

describe('formsFailedLink', () => {
  const pages = { admin: '/admin/forms', adminSubmissions: '/admin/forms/:id/submissions' }

  it('opens the one form\'s failed submissions', () => {
    expect(formsFailedLink({ failedForms: [{ id: 'frm 1', count: 2 }] }, pages)).toBe('/admin/forms/frm%201/submissions?deliveryStatus=failed')
  })

  it('opens the forms list when several forms have failures, or none', () => {
    expect(formsFailedLink({ failedForms: [{ id: 'a', count: 1 }, { id: 'b', count: 1 }] }, pages)).toBe('/admin/forms')
    expect(formsFailedLink({ failedForms: [] }, pages)).toBe('/admin/forms')
    expect(formsFailedLink({ failedForms: [{ id: 'a', count: 1 }] }, undefined)).toBeUndefined()
  })
})

describe('formsTrend', () => {
  it('compares with the period before', () => {
    expect(formsTrend(6, 4)).toEqual({ direction: 'up', delta: 2, percent: 50 })
    expect(formsTrend(1, 4)).toEqual({ direction: 'down', delta: -3, percent: -75 })
    expect(formsTrend(2, 0)).toEqual({ direction: 'up', delta: 2, percent: null })
  })
})
