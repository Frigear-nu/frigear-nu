// Test-only: runs an SMS task now (`sms:sweep` with `payload.now`, `sms:deliver`).
export default defineEventHandler(async (event) => {
  const { name, payload } = await readBody<{ name: string, payload?: Record<string, unknown> }>(event)
  return runTask(name, { payload: payload ?? {} })
})
