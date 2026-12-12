import type { PublicDonation } from '#shared/donations'

interface DonationRecipient {
  key: string
  name: string
  url: string | null
  logoUrl: string | null
  amountOre: number
  donations: PublicDonation[]
}

export function summarizePublicDonations(donations: PublicDonation[]) {
  const years = new Map<string, number>()
  const recipients = new Map<string, DonationRecipient>()
  let totalOre = 0

  for (const donation of donations.toSorted((a, b) => b.donatedOn.localeCompare(a.donatedOn))) {
    totalOre += donation.amountOre
    const year = donation.donatedOn.slice(0, 4)
    years.set(year, (years.get(year) ?? 0) + donation.amountOre)

    const name = donation.recipientName.trim()
    const key = name.toLowerCase()
    const recipient = recipients.get(key) ?? { key, name, url: null, logoUrl: null, amountOre: 0, donations: [] }
    recipient.url ??= donation.recipientUrl
    recipient.logoUrl ??= donation.recipientLogoUrl
    recipient.amountOre += donation.amountOre
    recipient.donations.push(donation)
    recipients.set(key, recipient)
  }

  return { totalOre, years: [...years], recipients: [...recipients.values()] }
}
