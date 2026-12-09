import { sqliteTable, text } from 'drizzle-orm/sqlite-core'

// Merged into `subscriptions` only with `stripe.settings.accounts: 'dynamic'`: the Stripe account the subscription
// lives in, so plan changes use that account. Static mode has no column. `null` for manual grants.
export const subscriptions = sqliteTable('subscriptions', {
  accountId: text('account_id'),
})
