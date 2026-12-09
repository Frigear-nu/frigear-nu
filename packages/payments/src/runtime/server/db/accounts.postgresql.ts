import { pgTable, text } from 'drizzle-orm/pg-core'

// Merged into `payments` only with `stripe.settings.accounts: 'dynamic'`: the Stripe account the payment's Checkout
// session (or invoice) lives in, so resume, refund and webhook updates use that account. Static mode has no column.
export const payments = pgTable('payments', {
  accountId: text('account_id'),
})
