import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { z } from 'zod'

const bodySchema = z.object({ email: z.string() })

// Test-only: the user's Stripe customer in the request's account (`x-tenant`), created on first use.
export default defineEventHandler(async (event) => {
  const { email } = await readValidatedBody(event, bodySchema.parse)
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1)
  if (!user) throw createError({ statusCode: 404 })
  const customerId = await ensureStripeCustomer(user.id, { event })
  const owner = await getStripeCustomerUser(customerId, { event })
  const { account } = await useStripeAccount(event)
  return { userId: user.id, customerId, account: account.id, ownerId: owner?.id ?? null }
})
