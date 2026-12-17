import PaymentsModule from '../../../src/module'

// Dynamic Stripe accounts: no keys in runtime config, the accounts come from the resolver registered by
// `modules/stripe-accounts.ts` (`server/stripe/accounts.ts`), picked per request by the `x-tenant` header.
export default defineNuxtConfig({
  modules: [
    '@nuxthub/core',
    '@frigear-nu/users',
    '@frigear-nu/stripe',
    PaymentsModule,
  ],
  runtimeConfig: {
    session: {
      password: 'a-test-only-session-password-at-least-32-chars',
    },
  },
  hub: {
    db: {
      dialect: 'sqlite',
      driver: 'libsql',
      applyMigrationsDuringBuild: false,
    },
    kv: true,
  },
  stripe: {
    settings: { accounts: 'dynamic' },
  },
  users: {
    settings: { admin: { page: false } },
  },
})
