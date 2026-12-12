import { z } from 'zod'
import type { Translated } from '@frigear-nu/ui/translated'

const optionalUrl = z.string().trim().max(2048).pipe(z.url({ protocol: /^https?$/ })).nullable()
const maximumOre = 2_147_483_647

export const donationInput = z.object({
  recipientName: z.string().trim().min(1).max(200),
  recipientUrl: optionalUrl,
  recipientLogoUrl: optionalUrl,
  amountOre: z.number().int().positive().max(maximumOre),
  donatedOn: z.iso.date(),
  operationId: z.string().trim().min(1).max(100).nullable(),
  note: z.string().trim().min(1).max(2000).nullable(),
  public: z.boolean(),
})

export type DonationInput = z.output<typeof donationInput>

export type DonationOperation = { id: string, name: Translated }
export type PublicDonation = Pick<DonationInput, 'recipientName' | 'recipientUrl' | 'recipientLogoUrl' | 'amountOre' | 'donatedOn'> & {
  operation: DonationOperation | null
}
export type AdminDonation = PublicDonation & Pick<DonationInput, 'public' | 'note'> & { id: string }

export const donationsApi = {
  public: '/api/donations',
  admin: '/api/admin/donations',
  record: (id: string) => `/api/admin/donations/${encodeURIComponent(id)}` as const,
  operations: '/api/admin/donations/operations',
  import: '/api/admin/donations/import',
} as const

/** Parse DKK decimal text without rounding or losing precision to floating point. */
export function donationAmountOre(value: string) {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(value.trim())
  if (!match) return undefined

  const amount = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
  return amount > 0 && amount <= maximumOre ? amount : undefined
}
