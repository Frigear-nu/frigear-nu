import { expectSchemaParity } from '@frigear-nu/module-kit/testing'
import { describe, expect, it } from 'vitest'
import * as sqlite from '../server/db/donations.sqlite'
import * as postgresql from '../server/db/donations.postgresql'
import { parseDonationsCsv } from '../server/utils/donations-csv'
import { donationAmountOre, donationInput } from '../shared/donations'

describe('donation schema', () => {
  it('matches on SQLite and PostgreSQL', () => {
    expectSchemaParity(sqlite, postgresql)
  })

  it('stores decimal DKK exactly in integer øre', () => {
    expect(donationAmountOre('25,10')).toBe(2510)
    expect(donationAmountOre('0.01')).toBe(1)
    expect(donationAmountOre('10.005')).toBeUndefined()
    expect(donationAmountOre('0')).toBeUndefined()
    expect(donationAmountOre('21474836.48')).toBeUndefined()
  })

  it('rejects invalid dates and non-HTTP recipient URLs', () => {
    expect(donationInput.shape.donatedOn.safeParse('2025-02-29').success).toBe(false)
    expect(donationInput.shape.recipientUrl.safeParse('javascript:alert(1)').success).toBe(false)
  })
})

describe('spreadsheet import', () => {
  it('preserves quoted commas, quotes and notes with line breaks', () => {
    const rows = parseDonationsCsv('\uFEFFrecipientName,amountDkk,donatedOn,note,public\r\n"Arts, Music & ""Co""",24.08,2026-02-28,"First line\r\nSecond line",true\r\n')
    expect(rows).toEqual([{
      recipientName: 'Arts, Music & "Co"',
      amountOre: 2408,
      donatedOn: '2026-02-28',
      recipientUrl: null,
      recipientLogoUrl: null,
      operationId: null,
      note: 'First line\r\nSecond line',
      public: true,
    }])
  })

  it('reads semicolon-delimited exports with decimal commas and defaults to hidden', () => {
    expect(parseDonationsCsv('recipientName;amountDkk;donatedOn;public\nForening;123,45;2026-10-10;'))
      .toEqual([expect.objectContaining({ recipientName: 'Forening', amountOre: 12345, public: false })])
  })

  it('rejects malformed or invalid rows after valid ones', () => {
    const valid = 'recipientName,amountDkk,donatedOn,public\nFirst,12,2026-01-01,true\n'
    expect(() => parseDonationsCsv(valid + 'Second,12,2026-02-30,')).toThrow('Row 3: check donatedOn.')
    expect(() => parseDonationsCsv(valid + '"Bad,12,2026-01-01,false')).toThrow('Invalid CSV at row 3.')
    expect(() => parseDonationsCsv(valid + 'Second,12,2026-01-01,yes')).toThrow('Row 3: public must be true, false or empty.')
  })
})
