import { getHeader } from 'h3'
import type { StripeAccount } from '../../../../../src/types'
import { defineStripeAccountResolver } from '../../../../../src/runtime/utils'

// Test-only tenants. A real app loads (and decrypts) the keys from its own database.
const accounts: Record<string, StripeAccount> = {
  acme: { id: 'acme', secretKey: 'sk_test_acme', webhookSecret: 'whsec_acme', publishableKey: 'pk_test_acme' },
  globex: { id: 'globex', secretKey: 'sk_test_globex', webhookSecret: 'whsec_globex', publishableKey: 'pk_test_globex' },
  nohook: { id: 'nohook', secretKey: 'sk_test_nohook' },
}

// The request's tenant comes from the `x-tenant` header; an id (stored, or from the webhook URL) wins.
export default defineStripeAccountResolver({
  resolve({ event, accountId }) {
    const id = accountId ?? (event ? getHeader(event, 'x-tenant') : undefined)
    return id ? accounts[id] ?? null : null
  },
  list: () => Object.keys(accounts),
})
