import type { SMSNotification } from '@frigear-nu/notify/types'

// Test-only: notify's SMS dispatch, which goes through SMS's notify driver.
export default defineEventHandler(async (event) => {
  await dispatchSMSNotification(await readBody<SMSNotification>(event))
  return { ok: true }
})
