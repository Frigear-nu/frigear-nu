// Test-only: the account ids for background work (the resolver's `list()`).
export default defineEventHandler(async () => ({ mode: getStripeAccountsMode(), ids: await listStripeAccountIds() }))
