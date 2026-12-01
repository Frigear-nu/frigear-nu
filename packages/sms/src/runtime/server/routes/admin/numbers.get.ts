import { smsAccess } from '../../../access'

// Every number: config providers' (read-only), API numbers and phone lines.
export default defineEventHandler(async (event) => {
  await authorize(event, smsAccess.permissions['system-admin:read'])
  return smsNumberDtos()
})
