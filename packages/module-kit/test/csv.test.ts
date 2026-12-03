import { describe, expect, it } from 'vitest'
import { csvCell, toCsv } from '../src/runtime/server'

describe('csvCell', () => {
  it('keeps plain values as they are, and empties null', () => {
    expect(csvCell('Kari Nordmann')).toBe('Kari Nordmann')
    expect(csvCell('æøå')).toBe('æøå')
    expect(csvCell(42)).toBe('42')
    expect(csvCell(true)).toBe('true')
    expect(csvCell(null)).toBe('')
    expect(csvCell(undefined)).toBe('')
    expect(csvCell('')).toBe('')
  })

  it('quotes cells with quotes, commas and line breaks, doubling the quotes', () => {
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('one\r\ntwo')).toBe('"one\r\ntwo"')
    expect(csvCell('one\ntwo')).toBe('"one\ntwo"')
  })

  it('neutralises what a spreadsheet would run as a formula', () => {
    expect(csvCell('=1+1')).toBe('\'=1+1')
    expect(csvCell('+45 12345678')).toBe('\'+45 12345678')
    expect(csvCell('-2')).toBe('\'-2')
    expect(csvCell('@SUM(A1)')).toBe('\'@SUM(A1)')
    expect(csvCell('  =cmd')).toBe('\'  =cmd')
    expect(csvCell('\t=1')).toBe('\'\t=1')
    expect(csvCell('=HYPERLINK("http://x","y")')).toBe('"\'=HYPERLINK(""http://x"",""y"")"')
    expect(csvCell('\nline')).toBe('"\'\nline"')
    expect(csvCell('a=b')).toBe('a=b')
    expect(csvCell('mail@example.com')).toBe('mail@example.com')
  })
})

describe('toCsv', () => {
  it('joins rows with CRLF after a byte order mark', () => {
    expect(toCsv([['Name', 'Note'], ['Kari', 'a,b'], ['=x', null]])).toBe('﻿Name,Note\r\nKari,"a,b"\r\n\'=x,\r\n')
  })

  it('leaves the byte order mark out on request, and is empty without rows', () => {
    expect(toCsv([['a', 'b']], { bom: false })).toBe('a,b\r\n')
    expect(toCsv([], { bom: false })).toBe('')
    expect(toCsv([])).toBe('﻿')
  })
})
