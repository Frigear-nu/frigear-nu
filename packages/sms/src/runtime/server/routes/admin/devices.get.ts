import { smsAccess } from '../../../access'

// Paired phones (and phones waiting to be paired).
export default defineEventHandler(async (event) => {
  await authorize(event, smsAccess.permissions['system-admin:read'])
  return smsListDevices()
})
