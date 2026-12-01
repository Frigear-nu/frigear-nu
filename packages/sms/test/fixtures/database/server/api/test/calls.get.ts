import type { FakeTwilioCall } from '../../plugins/fake-twilio'

// Test-only: the calls the fake Twilio received; `?reset=1` empties the list after reading.
export default defineEventHandler((event) => {
  const state = (globalThis as { __smsTwilio?: { calls: FakeTwilioCall[] } }).__smsTwilio ?? { calls: [] }
  const calls = [...state.calls]
  if (getQuery(event).reset) state.calls.length = 0
  return calls
})
