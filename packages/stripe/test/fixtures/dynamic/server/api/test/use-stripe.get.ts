// Test-only: `useStripe()` has no single account in dynamic mode, so it answers 501.
export default defineEventHandler(() => {
  useStripe()
  return { ok: true }
})
