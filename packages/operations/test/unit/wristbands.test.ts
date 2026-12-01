import { describe, expect, it } from 'vitest'
import {
  OperationWristbandCsvError,
  isOperationWristbandNfcUid,
  normalizeOperationWristbandNfcUid,
  operationWristbandNfcLast4,
  parseOperationWristbandCsv,
} from '../../src/runtime/utils/wristbands'

describe('wristband NFC UIDs', () => {
  it('drops separators and uppercases', () => {
    expect(normalizeOperationWristbandNfcUid('04:a2:2b:1c')).toBe('04A22B1C')
    expect(normalizeOperationWristbandNfcUid(' 04 a2-2b.1c ')).toBe('04A22B1C')
  })

  it('accepts 4, 7 and 10 byte UIDs in hex only', () => {
    expect(isOperationWristbandNfcUid('04A22B1C')).toBe(true)
    expect(isOperationWristbandNfcUid('04A22B1C3D4E5F')).toBe(true)
    expect(isOperationWristbandNfcUid('04A22B1C3D4E5F607182')).toBe(true)
    expect(isOperationWristbandNfcUid('04A22B1')).toBe(false)
    expect(isOperationWristbandNfcUid('04a22b1c')).toBe(false)
    expect(isOperationWristbandNfcUid('04A22B1G')).toBe(false)
  })

  it('shows the last 4 characters', () => {
    expect(operationWristbandNfcLast4('04A22B1C')).toBe('2B1C')
    expect(operationWristbandNfcLast4(null)).toBeNull()
  })
})

describe('wristband CSV', () => {
  it('reads comma, semicolon and tab separated files with aliases and quotes', () => {
    expect(parseOperationWristbandCsv('Email,Number,NFC UID\nada@example.com,1001,"04:A2:2B:1C"\n').rows).toEqual([
      { line: 2, email: 'ada@example.com', peopleNumber: '', userId: '', number: '1001', nfcUid: '04:A2:2B:1C' },
    ])
    expect(parseOperationWristbandCsv('people_number;number\r\nP-1;"10;01"\r\n').rows).toEqual([
      { line: 2, email: '', peopleNumber: 'P-1', userId: '', number: '10;01', nfcUid: '' },
    ])
    expect(parseOperationWristbandCsv('userId\tnumber\n7\t9').rows[0]).toMatchObject({ userId: '7', number: '9' })
  })

  it('counts lines past blank lines and quoted line breaks', () => {
    const { rows } = parseOperationWristbandCsv('﻿email,number,note\n\na@b.c,1,"two\nlines"\nd@e.f,2,x\n')
    expect(rows.map(row => [row.line, row.email])).toEqual([[3, 'a@b.c'], [5, 'd@e.f']])
  })

  it('refuses files without the needed columns or with too many rows', () => {
    const code = (text: string, maxRows?: number) => {
      try {
        parseOperationWristbandCsv(text, { maxRows })
      }
      catch (error) {
        return error instanceof OperationWristbandCsvError ? error.code : 'other'
      }
      return null
    }
    expect(code('')).toBe('empty')
    expect(code('email,nfcUid\na,b')).toBe('missing_number_column')
    expect(code('number,nfcUid\n1,b')).toBe('missing_identity_column')
    expect(code('email,number\na,1\nb,2\nc,3', 2)).toBe('too_many_rows')
    expect(code('email,number\na,1')).toBeNull()
  })
})
