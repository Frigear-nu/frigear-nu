import { describe, expect, it } from 'vitest'
import { findGeneralAssemblyEvent, generalAssemblyYear } from '../shared/assembly/year'

describe('general assembly links', () => {
  it('uses the year in Copenhagen at the UTC year boundary', () => {
    expect(generalAssemblyYear('2026-12-31T23:30:00Z')).toBe('2027')
  })

  it('selects the first general assembly with a matching event slug', () => {
    const startsAt = '2027-03-20T14:00:00Z'
    const assembly = { slug: 'general-assembly-2027', startsAt }
    expect(findGeneralAssemblyEvent([
      { slug: 'volunteer-meeting', startsAt },
      { slug: 'general-assembly-2026', startsAt },
      assembly,
      { slug: 'general-assembly', startsAt },
    ])).toBe(assembly)
    expect(findGeneralAssemblyEvent([{ slug: 'volunteer-meeting', startsAt }])).toBeUndefined()
  })
})
