import { z } from 'zod'

// Test-only: gives a user an active subscription on a plan (or none), for the fixture's `plan` grant kind.
export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, z.object({ userId: z.string(), plan: z.string().nullable() }).parse)
  testSetPlan(body.userId, body.plan)
  return { ok: true }
})
