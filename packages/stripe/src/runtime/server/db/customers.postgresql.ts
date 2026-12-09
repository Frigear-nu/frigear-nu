import { pgTable, text, integer, primaryKey, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'

// Registered in `dynamic` accounts mode only: one Stripe customer per (account, user), since a customer id belongs to
// one Stripe account. Static mode keeps `users.stripe_customer_id` instead. There is deliberately no foreign key to
// `users` (another module's table, generated into another file).
export const stripeCustomers = pgTable('stripe_customers', {
  /** The `StripeAccount.id` the customer lives in. */
  accountId: text('account_id').notNull(),
  userId: integer('user_id').notNull(),
  /** The Stripe customer id (`cus_...`). */
  customerId: text('customer_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().$defaultFn(() => new Date()),
}, t => [
  primaryKey({ columns: [t.accountId, t.userId] }),
  uniqueIndex('stripe_customers_account_customer_idx').on(t.accountId, t.customerId),
])
