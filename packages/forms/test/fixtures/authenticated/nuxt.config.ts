import { fileURLToPath } from 'node:url'
import { addPolicies, addRole, setRoleProvider } from '@frigear-nu/auth/utils'
import FormsModule from '../../../src/module'

export default defineNuxtConfig({
  modules: [
    '@nuxt/ui',
    '@nuxthub/core',
    '@frigear-nu/users',
    '@frigear-nu/admin',
    FormsModule,
    // Roles without `@frigear-nu/authorization`: a provider reading the test user's email (see `server/roles/provider.ts`).
    (_options, nuxt) => {
      addRole(nuxt, { name: 'formsmanager', label: 'Forms manager', grant: ['forms:manage', 'forms:credentials', 'forms:pii'] })
      addRole(nuxt, { name: 'wild', label: 'Wildcard staff', grant: ['forms:*'] })
      setRoleProvider(nuxt, { path: fileURLToPath(new URL('./server/roles/provider', import.meta.url)) })
      // Record policies on `forms:manage` and `forms:credentials` (`server/policies.ts`): staff on `@scoped.test` manage
      // `scoped-*` forms only.
      addPolicies(nuxt, { path: fileURLToPath(new URL('./server/policies', import.meta.url)), host: true })
    },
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
    blob: true,
  },
  forms: {
    settings: {
      mcp: true,
      pages: { form: true, admin: true, adminForm: true, adminSubmissions: true, adminSubmission: true },
      rateLimit: 0,
    },
    // Forms managed here (`managed.*` tests): a published form and a template (published, yet never public).
    managed: [
      { slug: 'managed-contact', name: 'Managed contact', definition: { mode: 'single', storage: 'db', steps: [{ id: 's', fields: [{ key: 'message', type: 'text', required: true }] }] } },
      { slug: 'greeting-template', name: 'Greeting template', type: 'template', status: 'published', definition: { mode: 'single', storage: 'db', steps: [{ id: 's', fields: [{ key: 'hello', type: 'text' }] }] } },
    ],
    // Only recaptcha has an environment secret, so tests can tell it apart from a per-form one.
    captcha: { recaptcha: { secretKey: 'env-recaptcha-secret' } },
    // Lookups answered only by the test register in `server/plugins/company-register.ts`.
    companyLookup: { drivers: { DK: 'custom', NO: './server/company-lookup/test-register' } },
  },
  notify: {
    email: { driver: './server/utils/mail-driver' },
  },
})
