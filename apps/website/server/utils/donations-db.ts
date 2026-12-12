import { db, schema } from '@nuxthub/db'
import { and, desc, eq, inArray } from 'drizzle-orm'
import { apiError, chunkParams, likeContains, notFound, orderByQuery, paginate, pageQuery, pageRange } from '@frigear-nu/module-kit/server'
import type { AdminDonation, DonationInput, PublicDonation } from '#shared/donations'

const { donations, operations } = schema

function donationQuery(publicOnly = false) {
  return db.select({
    donation: donations,
    operation: { id: operations.id, name: operations.name },
  }).from(donations).leftJoin(operations, publicOnly
    ? and(eq(donations.operationId, operations.id), eq(operations.public, true))
    : eq(donations.operationId, operations.id))
}

type DonationRow = Awaited<ReturnType<typeof donationQuery>>[number]

export function toPublicDonationDto({ donation, operation }: DonationRow): PublicDonation {
  const { recipientName, recipientUrl, recipientLogoUrl, amountOre, donatedOn } = donation
  return { recipientName, recipientUrl, recipientLogoUrl, amountOre, donatedOn, operation }
}

export function toAdminDonationDto(row: DonationRow): AdminDonation {
  return { ...toPublicDonationDto(row), id: row.donation.id, note: row.donation.note, public: row.donation.public }
}

export async function listPublicDonations() {
  const rows = await donationQuery(true).where(eq(donations.public, true))
    .orderBy(desc(donations.donatedOn), desc(donations.id))
  return rows.map(toPublicDonationDto)
}

export const donationsPageQuery = pageQuery({ sort: ['donatedOn', 'recipientName', 'amountOre'] })

export async function listAdminDonations(query: ReturnType<typeof donationsPageQuery.parse>) {
  const filter = query.q ? likeContains(donations.recipientName, query.q) : undefined
  const { limit, offset } = pageRange(query)
  const [rows, total] = await Promise.all([
    donationQuery().where(filter).orderBy(...orderByQuery(donations, query, { tiebreaker: donations.id }))
      .limit(limit).offset(offset),
    db.$count(donations, filter),
  ])
  return paginate({ items: rows.map(toAdminDonationDto), query, total })
}

export async function loadAdminDonation(id: string) {
  const [row] = await donationQuery().where(eq(donations.id, id)).limit(1)
  if (!row) throw notFound('Donation not found')
  return row
}

export async function validateDonationOperations(inputs: DonationInput[]) {
  const ids = [...new Set(inputs.flatMap(({ operationId }) => operationId ? [operationId] : []))]
  const found = new Set<string>()
  for (const chunk of chunkParams(ids)) {
    const rows = await db.select({ id: operations.id }).from(operations).where(inArray(operations.id, chunk))
    rows.forEach(row => found.add(row.id))
  }
  const invalid = inputs.findIndex(input => input.operationId && !found.has(input.operationId))
  if (invalid >= 0) throw apiError(400, 'donation_operation_not_found', 'Operation not found', { row: invalid + 1 })
}
