import { describe, expect, it } from 'vitest'
import { FRIGEAR_ID_SEARCH_LIMIT, isFrigearIdNumber, maskFrigearIdEmail, toFrigearIdMatches } from '../server/utils/frigear-id-lookup'

const ref = (id: number, name: string | null, email: string | null) => ({ id, name, email, avatar: null })

describe('isFrigearIdNumber', () => {
  it('takes the number under the QR code, not a signed code, an email or a name', () => {
    expect(isFrigearIdNumber('1')).toBe(true)
    expect(isFrigearIdNumber('004217')).toBe(true)
    expect(isFrigearIdNumber('urn:frigear:id:eyJ')).toBe(false)
    expect(isFrigearIdNumber('ada@example.com')).toBe(false)
    expect(isFrigearIdNumber('Ada 2')).toBe(false)
    expect(isFrigearIdNumber('1234567890123456')).toBe(false)
  })
})

describe('maskFrigearIdEmail', () => {
  it('keeps the first letter and the domain', () => {
    expect(maskFrigearIdEmail('ada@example.com')).toBe('a***@example.com')
    expect(maskFrigearIdEmail('broken')).toBe('***')
    expect(maskFrigearIdEmail(null)).toBeNull()
  })
})

describe('toFrigearIdMatches', () => {
  it('keeps only the exact address, any case, for an email search', () => {
    const refs = [ref(1, 'Ada', 'ada@example.com'), ref(2, 'Kada', 'kada@example.com'), ref(3, 'No email', null)]
    expect(toFrigearIdMatches(refs, ' ADA@Example.com ')).toEqual([{ id: '1', name: 'Ada', avatar: null, email: 'a***@example.com' }])
    expect(toFrigearIdMatches(refs, 'nobody@example.com')).toEqual([])
  })

  it('keeps every name match, masked, at most the limit, and makes avatars absolute', () => {
    const refs = Array.from({ length: FRIGEAR_ID_SEARCH_LIMIT + 3 }, (_, index) => ({ ...ref(index + 1, `Anna ${index}`, `anna${index}@example.com`), avatar: '/a.png' }))
    const matches = toFrigearIdMatches(refs, 'anna', value => value && `https://frigear.test${value}`)
    expect(matches).toHaveLength(FRIGEAR_ID_SEARCH_LIMIT)
    expect(matches[0]).toEqual({ id: '1', name: 'Anna 0', avatar: 'https://frigear.test/a.png', email: 'a***@example.com' })
  })
})
