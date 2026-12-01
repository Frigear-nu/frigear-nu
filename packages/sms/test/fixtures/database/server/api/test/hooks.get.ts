import type { RecordedHook } from '../../plugins/hook-recorder'

// Test-only: the recorded `sms:*` hooks; `?reset=1` empties the list after reading.
export default defineEventHandler((event) => {
  const recorded = (globalThis as { __smsHooks?: RecordedHook[] }).__smsHooks ?? []
  const copy = [...recorded]
  if (getQuery(event).reset) recorded.length = 0
  return copy
})
