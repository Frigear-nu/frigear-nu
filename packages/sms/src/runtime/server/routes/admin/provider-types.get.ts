import { types } from '#sms/server-registry'
import { smsAccess } from '../../../access'
import type { SmsProviderTypeDto } from '../../../../types'

// The provider types the app knows (built-in and `extendSms`), with their settings, for the admin form.
export default defineEventHandler(async (event): Promise<SmsProviderTypeDto[]> => {
  await authorize(event, smsAccess.permissions['system-admin:read'])
  return Object.values(types).sort((a, b) => a.type.localeCompare(b.type))
})
