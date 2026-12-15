import { donationsAccess } from '#shared/donations-access'

export default defineEventHandler(async (event) => {
  await authorize(event, donationsAccess.permissions.manage)
  setResponseHeader(event, 'Cache-Control', 'private, no-store')
  return listAdminDonations(await getValidatedQuery(event, donationsPageQuery.parse))
})
