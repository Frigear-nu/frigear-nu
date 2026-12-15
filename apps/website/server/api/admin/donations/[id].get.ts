import { idParams } from '@frigear-nu/module-kit/server'
import { donationsAccess } from '#shared/donations-access'

export default defineEventHandler(async (event) => {
  await authorize(event, donationsAccess.permissions.manage)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const row = await loadAdminDonation(id)
  await authorize(event, donationsAccess.permissions.manage, row.donation)
  setResponseHeader(event, 'Cache-Control', 'private, no-store')
  return toAdminDonationDto(row)
})
