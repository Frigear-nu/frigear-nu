import { smsAccess } from '../../../access'

// The numbers a message can go out from now, for a "From" picker in other modules (campaigns): a read-only list that
// needs only `sms:send-numbers`, not the system settings.
export default defineEventHandler(async (event) => {
  await authorize(event, smsAccess.permissions['send-numbers'])
  return smsSendNumberDtos()
})
