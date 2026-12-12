import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { idParams, notFound } from '@frigear-nu/module-kit/server'
import { donationInput } from '#shared/donations'
import { donationsAccess } from '#shared/donations-access'

export default defineEventHandler(async (event) => {
  await authorize(event, donationsAccess.permissions.manage)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const changes = await readValidatedBody(event, donationInput.partial().parse)
  const current = await loadAdminDonation(id)
  await authorize(event, donationsAccess.permissions.manage, current.donation)
  if (changes.operationId) await validateDonationOperations([{ ...current.donation, operationId: changes.operationId }])

  if (!Object.keys(changes).length) return toAdminDonationDto(current)
  const [updated] = await db.update(schema.donations).set(changes).where(eq(schema.donations.id, id)).returning()
  if (!updated) throw notFound('Donation not found')
  return toAdminDonationDto(await loadAdminDonation(id))
})
