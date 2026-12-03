import { fileURLToPath } from 'node:url'
import { addRole, setRoleProvider } from '@frigear-nu/auth/utils'
import AuditLogModule from '../../../src/module'

export default defineNuxtConfig({
  modules: [
    '@nuxt/ui',
    '@nuxthub/core',
    '@frigear-nu/users',
    AuditLogModule,
    // Roles without `@frigear-nu/authorization`: a provider reading the test user's email (see `server/roles/provider.ts`).
    // `admin` holds `*` and what the module grants it (`audit:pii`, `audit-export:pii`: `*` never covers them);
    // `auditor` reads the log but may not export it; `wild` holds `*` only.
    (_options, nuxt) => {
      addRole(nuxt, { name: 'admin', label: 'Admin', grant: ['*'] })
      addRole(nuxt, { name: 'auditor', label: 'Auditor', grant: ['audit:pii'] })
      addRole(nuxt, { name: 'wild', label: 'Wildcard staff', grant: ['*'] })
      setRoleProvider(nuxt, { path: fileURLToPath(new URL('./server/roles/provider', import.meta.url)) })
    },
  ],
  pages: true,
  runtimeConfig: {
    // Seals the sessions.
    appSecret: 'a-test-only-app-secret-at-least-32-characters',
  },
  hub: {
    db: {
      dialect: 'sqlite',
      driver: 'libsql',
      applyMigrationsDuringBuild: false,
    },
  },
  auditLog: {
    // The suite runs the prune itself (`/api/test/prune`).
    retentionDays: 30,
    retentionCron: false,
  },
})
