import MyModule from '../../../src/module'

// Dynamic accounts mode: no keys in runtime config, every Stripe account comes from the resolver registered by
// `modules/stripe-accounts.ts` (`server/stripe/accounts.ts`).
export default defineNuxtConfig({
  modules: [
    '@nuxthub/core',
    '@frigear-nu/users',
    MyModule,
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
})
