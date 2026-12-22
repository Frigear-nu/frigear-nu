import { describe, expect, it } from 'vitest'
import { normalizeUserLocale, pathInLocale, userLocaleRedirect } from '../../src/runtime/utils/locale'
import { localeField } from '../../src/runtime/server/schemas'

describe('normalizeUserLocale', () => {
  it('takes the app\'s i18n locales only, matched without case and spelled as the app does', () => {
    const known = ['da', 'en', 'en-GB']
    expect(normalizeUserLocale('da', known)).toBe('da')
    expect(normalizeUserLocale(' EN-gb ', known)).toBe('en-GB')
    for (const value of ['de', 'da-DK', '', '  ', null, undefined, 42]) {
      expect(normalizeUserLocale(value, known), String(value)).toBeNull()
    }
  })

  it('takes a short BCP-47 tag when the app has no i18n locales', () => {
    for (const value of ['da', 'en-GB', 'zh-Hant-TW', 'fil']) expect(normalizeUserLocale(value)).toBe(value)
    for (const value of ['english', 'e', 'en_GB', 'en-', 'a-b-c-d', `en-${'x'.repeat(20)}`, '']) {
      expect(normalizeUserLocale(value), value).toBeNull()
    }
  })
})

describe('localeField', () => {
  it('stores a valid language, clears with an empty string or null, and refuses anything else', () => {
    expect(localeField(['da', 'en']).parse('DA')).toBe('da')
    expect(localeField().parse('en-GB')).toBe('en-GB')
    expect(localeField().parse('')).toBeNull()
    expect(localeField().parse(null)).toBeNull()
    expect(localeField(['da', 'en']).safeParse('de').success).toBe(false)
    expect(localeField().safeParse('not a tag').success).toBe(false)
  })
})

const routing = { strategy: 'prefix_except_default', defaultLocale: 'da', locales: ['da', 'en'] }

describe('userLocaleRedirect', () => {
  it('sends a path without a prefix to the saved language, query and hash included', () => {
    expect(userLocaleRedirect('/events', 'en', routing)).toBe('/en/events')
    expect(userLocaleRedirect('/events?a=1&next=/da/x#top', 'EN', routing)).toBe('/en/events?a=1&next=/da/x#top')
    expect(userLocaleRedirect('/', 'en', routing)).toBe('/en')
    expect(userLocaleRedirect('/?a=1', 'en', routing)).toBe('/en?a=1')
    expect(userLocaleRedirect('/english', 'en', routing)).toBe('/en/english')
  })

  it('leaves a path that names its language alone', () => {
    for (const path of ['/en', '/en?a=1', '/en/events', '/da/events']) {
      expect(userLocaleRedirect(path, 'en', routing), path).toBeNull()
    }
  })

  it('does nothing for the default language, none, or one the app does not have', () => {
    for (const saved of ['da', 'DA', null, undefined, '', 'sv', 'en-GB']) {
      expect(userLocaleRedirect('/events', saved, routing), String(saved)).toBeNull()
    }
  })

  it('only acts under strategies where a path without a prefix is in the default locale', () => {
    expect(userLocaleRedirect('/events', 'en', { ...routing, strategy: 'prefix_and_default' })).toBe('/en/events')
    expect(userLocaleRedirect('/events', 'en', { ...routing, strategy: 'prefix' })).toBeNull()
    expect(userLocaleRedirect('/events', 'en', { ...routing, strategy: 'no_prefix' })).toBeNull()
    expect(userLocaleRedirect('/events', 'en', null)).toBeNull()
  })
})

describe('pathInLocale', () => {
  it('replaces the prefix a path has', () => {
    expect(pathInLocale('/en/events?a=1', 'da', routing)).toBe('/events?a=1')
    expect(pathInLocale('/en', 'da', routing)).toBe('/')
    expect(pathInLocale('/en/events', 'en', routing)).toBe('/en/events')
    expect(pathInLocale('/da/events', 'en', { ...routing, strategy: 'prefix' })).toBe('/en/events')
  })
})
