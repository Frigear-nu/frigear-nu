import { addPermission, addRole } from '@frigear-nu/auth/utils'
import MyModule from '../../../src/module'

// The users module with its admin area and MCP tools on, shared by every suite of `admin.test.ts`.
export default defineNuxtConfig({
  modules: [
    '@nuxthub/core',
    '@frigear-nu/admin',
    '@frigear-nu/widget',
    MyModule,
    // A second permission, for a token that lacks `users:read`. The roles (no `@frigear-nu/authorization` here): the
    // `server/plugins/roles.ts` plugin hands them out by email through `authorization:roles`.
    (_options, nuxt) => {
      addPermission(nuxt, { name: 'test:read', description: 'Test permission' })
      addRole(nuxt,
        { name: 'admin', label: 'Admin', grant: ['*'], source: 'host' },
        { name: 'coordinator', label: 'Coordinator', grant: ['users:*'], source: 'host' },
      )
    },
  ],
  runtimeConfig: {
    session: {
      password: 'a-test-only-session-password-at-least-32-chars',
    },
    // The key the terms acceptances hash the IP address with is derived from it.
    appSecret: 'a-test-only-app-secret-at-least-32-characters',
  },
  // The tests read the counts right after changing the data: no server cache (`defineCachedFunction` always misses).
  nitro: { storage: { cache: { driver: 'null' } }, devStorage: { cache: { driver: 'null' } } },
  hub: {
    db: {
      dialect: 'sqlite',
      driver: 'libsql',
      applyMigrationsDuringBuild: false,
    },
    // Uploaded avatars (`users.avatarUpload`), on the local filesystem in `.data`.
    blob: true,
  },
  // The admin area is unguarded here (no authorization module); the users admin API still checks permissions.
  admin: { settings: { permission: false } },
  authentication: {
    settings: { magicLink: true },
  },
  notify: {
    email: { driver: './server/utils/mail-driver' },
  },
  users: {
    avatarUpload: true,
    // Small, so the suite can send a file that is too large.
    maxAvatarBytes: 64 * 1024,
    settings: { admin: true, mcp: true },
    // Terms acceptance: the history table, the `acceptedTermsVersion` column and the `me/terms` routes.
    terms: {
      url: '/legal/terms',
      privacyUrl: '/legal/privacy',
      files: { en: 'legal/terms.en.md', da: 'legal/terms.da.md' },
    },
  },
})
