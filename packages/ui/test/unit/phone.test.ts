import { describe, expect, it } from 'vitest'
import { appPhoneCountryOf, composePhone, defaultPhoneCountry, localeRegion, parsePhone, phoneCountries, phoneIssue } from '../../src/runtime/shared/phone'

describe('phone helpers', () => {
  it('merges country and number, dropping a trunk 0 (not for Italy)', () => {
    expect(composePhone('DK', '12 34 56 78')).toBe('+4512345678')
    expect(composePhone('GB', '07911 123456')).toBe('+447911123456')
    expect(composePhone('IT', '06 1234567')).toBe('+39061234567')
    expect(composePhone('DK', '')).toBe('')
    expect(composePhone('XX', '1234')).toBe('')
  })

  it('splits a stored value back into country and number', () => {
    expect(parsePhone('+4512345678', undefined, 'SE')).toEqual({ country: 'DK', national: '12345678' })
    expect(parsePhone('+12025550123', undefined, 'DK', 'CA')).toEqual({ country: 'CA', national: '2025550123' })
    expect(parsePhone('+4512345678', ['SE'], 'SE')).toEqual({ country: 'SE', national: '4512345678' })
    // A number stored without `+` keeps its digits under the fallback country.
    expect(parsePhone('12 34 56 78', undefined, 'DK')).toEqual({ country: 'DK', national: '12345678' })
    expect(parsePhone('', undefined, 'NO')).toEqual({ country: 'NO', national: '' })
  })

  it('offers the allow-list in its order, or every country', () => {
    expect(phoneCountries(['se', 'DK', 'XX']).map(country => country.code)).toEqual(['SE', 'DK'])
    expect(phoneCountries().length).toBeGreaterThan(200)
  })

  it('picks the first preferred country that is offered', () => {
    expect(defaultPhoneCountry(['SE', 'NO'], ['dk', 'no'])).toBe('NO')
    expect(defaultPhoneCountry(['SE', 'NO'], [undefined])).toBe('SE')
    expect(defaultPhoneCountry(undefined, [undefined, 'DK'])).toBe('DK')
  })

  it('reads the default country from the app config and the language', () => {
    expect(appPhoneCountryOf({ frigearUi: { phoneCountry: 'dk' } })).toBe('DK')
    expect(appPhoneCountryOf({ frigearUi: { phoneCountry: 'XX' } })).toBeUndefined()
    expect(appPhoneCountryOf({})).toBeUndefined()
    expect(localeRegion('da')).toBe('DK')
    expect(localeRegion('en-GB')).toBe('GB')
    expect(localeRegion(undefined)).toBeUndefined()
  })

  it('checks an international number', () => {
    expect(phoneIssue('+4512345678')).toBeUndefined()
    expect(phoneIssue('+45 12 34 56 78')).toBeUndefined()
    expect(phoneIssue('12345678')).toBe('format')
    expect(phoneIssue('+45123')).toBe('format')
    expect(phoneIssue('+4512345678901234')).toBe('format')
    expect(phoneIssue('+4791234567', ['DK', 'SE'])).toBe('country')
  })
})
