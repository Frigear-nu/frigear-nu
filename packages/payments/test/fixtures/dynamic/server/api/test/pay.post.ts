import { z } from 'zod'

const bodySchema = z.object({
  items: z.array(z.object({ name: z.string(), amount: z.number(), currency: z.string() })),
})

// Test-only: the module exposes createPayment as a server util, not as a route. Charges in the request's account.
export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event)
  const { items } = await readValidatedBody(event, bodySchema.parse)
  return createPayment({ userId: user.id, items, successUrl: '/done', cancelUrl: '/cancel' }, event)
})
