import { describe, expect, it } from 'vitest'
import type { PublicDonation } from '../shared/donations'
import { summarizePublicDonations } from '../app/utils/donation-totals'

function donation(overrides: Partial<PublicDonation>): PublicDonation {
  return {
    recipientName: 'Green Space',
    recipientUrl: 'https://example.org',
    recipientLogoUrl: null,
    amountOre: 120050,
    donatedOn: '2025-12-31',
    operation: null,
    ...overrides,
  }
}

describe('public donation totals', () => {
  it('sums amounts in øre by year and recipient, retaining individual donations', () => {
    const previous = donation({})
    const newest = donation({ recipientName: 'Green space', recipientUrl: null, donatedOn: '2026-01-01', amountOre: 151 })
    const other = donation({ recipientName: 'Local Youth', donatedOn: '2026-03-01', amountOre: 200 })
    const summary = summarizePublicDonations([previous, newest, other])

    expect(summary.totalOre).toBe(120401)
    expect(summary.years).toEqual([['2026', 351], ['2025', 120050]])
    expect(summary.recipients).toHaveLength(2)
    expect(summary.recipients[1]).toMatchObject({
      name: 'Green space',
      url: 'https://example.org',
      amountOre: 120201,
      donations: [newest, previous],
    })
  })

  it('starts with no recipients or yearly totals', () => {
    expect(summarizePublicDonations([])).toEqual({ totalOre: 0, years: [], recipients: [] })
  })
})
