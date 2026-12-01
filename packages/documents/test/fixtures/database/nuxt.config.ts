import { fileURLToPath } from 'node:url'
import { addRole, extendGrants, setDefaultRoles, setRoleProvider } from '@frigear-nu/auth/utils'
import DocumentsModule from '../../../src/module'

export default defineNuxtConfig({
  modules: [
    '@nuxt/ui',
    '@nuxthub/core',
    '@frigear-nu/users',
    DocumentsModule,
    // Roles without `@frigear-nu/authorization`: a provider reading the test user's email (see `server/roles/provider.ts`).
    // `coordinator` holds `documents:manage`; every signed-in user holds `member`.
    (_options, nuxt) => {
      addRole(nuxt, { name: 'coordinator', label: 'Coordinator', grant: ['documents:manage'] })
      addRole(nuxt, { name: 'crew', label: 'Crew', grant: [] })
      addRole(nuxt, { name: 'member', label: 'Member', grant: [] })
      setDefaultRoles(nuxt, ['member'])
      setRoleProvider(nuxt, { path: fileURLToPath(new URL('./server/roles/provider', import.meta.url)) })
      // `role` grants without `@frigear-nu/authorization`, and `plan` grants without `@frigear-nu/subscriptions`:
      // stand-in kinds with the same shapes (`grants/`).
      extendGrants(nuxt, { kind: 'role', label: 'Role', server: fileURLToPath(new URL('./grants/role', import.meta.url)) })
      extendGrants(nuxt, { kind: 'plan', label: 'Plan', server: fileURLToPath(new URL('./grants/plan', import.meta.url)) })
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
    blob: true,
  },
  documents: {
    // Small, so the size limit is cheap to test.
    settings: { maxFileBytes: 64 * 1024 },
  },
})
