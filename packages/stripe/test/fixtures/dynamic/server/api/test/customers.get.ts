import { db, schema } from '@nuxthub/db'

// Test-only: the `stripe_customers` rows.
export default defineEventHandler(() => db.select().from((schema as unknown as { stripeCustomers: typeof schema.users }).stripeCustomers))
