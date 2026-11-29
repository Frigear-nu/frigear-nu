import { describe, expect, it } from 'vitest'
import { findInboxLinks, replaceInboxLinks } from '../../src/runtime/utils/links'

describe('findInboxLinks', () => {
  it('finds http(s) links once each, in order, without the punctuation around them', () => {
    const text = 'See https://example.org/a. Or (http://example.org/b), and https://example.org/a again! mailto:x@example.org'
    expect(findInboxLinks(text)).toEqual(['https://example.org/a', 'http://example.org/b'])
  })

  it('keeps brackets that belong to the link, query strings and fragments', () => {
    expect(findInboxLinks('Read https://en.wikipedia.org/wiki/Foo_(bar).')).toEqual(['https://en.wikipedia.org/wiki/Foo_(bar)'])
    expect(findInboxLinks('[https://example.org/x?a=1&b=2#top]')).toEqual(['https://example.org/x?a=1&b=2#top'])
    expect(findInboxLinks('"https://example.org/q"')).toEqual(['https://example.org/q'])
  })

  it('finds nothing in text without links', () => {
    expect(findInboxLinks('Call us on 12 34 56 78 or write to example.org')).toEqual([])
  })
})

describe('replaceInboxLinks', () => {
  it('swaps every occurrence of a known link and keeps the text around it', () => {
    const map = new Map([['https://example.org/a', 'https://frg.nu/l/AAAAAAA']])
    expect(replaceInboxLinks('A: https://example.org/a. Again (https://example.org/a) and https://example.org/b', map))
      .toBe('A: https://frg.nu/l/AAAAAAA. Again (https://frg.nu/l/AAAAAAA) and https://example.org/b')
  })
})
