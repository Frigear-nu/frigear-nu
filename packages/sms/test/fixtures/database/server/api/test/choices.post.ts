import type { NotificationChoices } from '@frigear-nu/notify/types'
import store from '../../../choices-store'

// Test-only: writes a user's notification choices.
export default defineEventHandler(async (event) => {
  const { userId, choices } = await readBody<{ userId: number, choices: NotificationChoices }>(event)
  await store.writeChoices(userId, choices)
  return { ok: true }
})
