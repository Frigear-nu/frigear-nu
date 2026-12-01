import type { SendSmsInput } from '../../../../../../src/types'

// Test-only: `sendSms` as another module calls it.
export default defineEventHandler(async (event) => {
  const body = await readBody<SendSmsInput>(event)
  return sendSms({ ...body, event })
})
