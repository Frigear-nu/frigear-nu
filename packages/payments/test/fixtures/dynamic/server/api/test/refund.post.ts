// Test-only: a refund without a request (e.g. from a task): the payment's stored account is used.
export default defineEventHandler(async (event) => {
  const { id } = await readBody<{ id: string }>(event)
  await refundPayment(id)
  return { ok: true }
})
