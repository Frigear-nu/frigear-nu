import { smsAccess } from '../../../access'

// Config providers (read-only), the phones' provider and database providers. Secrets are never answered.
export default defineEventHandler(async (event) => {
  await authorize(event, smsAccess.permissions['system-admin:read'])
  return smsProviderDtos()
})
