import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { idParams, noContent } from '@frigear-nu/module-kit/server'
import { donationsAccess } from '#shared/donations-access'

export default defineEventHandler(async (event) => {
  await authorize(event, donationsAccess.permissions.manage)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const { donation } = await loadAdminDonation(id)
  await authorize(event, donationsAccess.permissions.manage, donation)
  await db.delete(schema.donations).where(eq(schema.donations.id, id))
  return noContent(event)
})
