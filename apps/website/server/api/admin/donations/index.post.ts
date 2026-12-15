import { db, schema } from '@nuxthub/db'
import { createId } from '@paralleldrive/cuid2'
import { created } from '@frigear-nu/module-kit/server'
import { donationInput } from '#shared/donations'
import { donationsAccess } from '#shared/donations-access'

export default defineEventHandler(async (event) => {
  await authorize(event, donationsAccess.permissions.manage)
  const input = await readValidatedBody(event, donationInput.parse)
  await validateDonationOperations([input])
  const id = `don_${createId()}`
  await db.insert(schema.donations).values({ id, ...input })
  return created(event, toAdminDonationDto(await loadAdminDonation(id)))
})
