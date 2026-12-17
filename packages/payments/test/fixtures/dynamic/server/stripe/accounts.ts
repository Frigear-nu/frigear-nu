import { getHeader } from 'h3'
import { defineStripeAccountResolver } from '@frigear-nu/stripe/utils'
import type { StripeAccount } from '@frigear-nu/stripe/utils'

// Test-only tenants. A real app loads (and decrypts) the keys from its own database.
const accounts: Record<string, StripeAccount> = {
  acme: { id: 'acme', secretKey: 'sk_test_acme', webhookSecret: 'whsec_acme' },
  globex: { id: 'globex', secretKey: 'sk_test_globex', webhookSecret: 'whsec_globex' },
}

// The request's tenant comes from the `x-tenant` header; a stored id (or the webhook URL's) wins.
export default defineStripeAccountResolver({
  resolve({ event, accountId }) {
    const id = accountId ?? (event ? getHeader(event, 'x-tenant') : undefined)
    return id ? accounts[id] ?? null : null
  },
  list: () => Object.keys(accounts),
})
