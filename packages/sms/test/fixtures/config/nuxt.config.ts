import { fileURLToPath } from 'node:url'
import { addRole, setRoleProvider } from '@frigear-nu/auth/utils'
import SmsModule from '../../../src/module'

// SMS without its database (`sms.database: false`): providers come from config only. The app still has `hub.db` for
// its users (auth), but SMS registers no tables and stores nothing. Twilio is faked (`server/plugins/fake-twilio.ts`).
export default defineNuxtConfig({
  modules: [
    '@nuxthub/core',
    '@frigear-nu/users',
    SmsModule,
    // Roles without `@frigear-nu/authorization`: admin@example.com is `admin` (see `server/roles/provider.ts`), which
    // holds what SMS grants to admin.
    (_options, nuxt) => {
      addRole(nuxt, { name: 'admin', label: 'Admin', grant: [] })
      setRoleProvider(nuxt, { path: fileURLToPath(new URL('./server/roles/provider', import.meta.url)) })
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
  },
  sms: {
    database: false,
    providers: {
      // Test credentials only (the fake Twilio accepts them).
      twilio: { type: 'twilio', name: 'Twilio', accountSid: 'ACtest', authToken: 'test-auth-token', numbers: '+4520000001', priority: 10 },
      backup: { type: 'twilio', name: 'Backup', accountSid: 'ACbackup', authToken: 'backup-auth-token', numbers: ['+4520000002', 'Info Desk'], priority: 20 },
      incomplete: { type: 'twilio', name: 'Incomplete', accountSid: 'ACnone', numbers: '+4520000003' },
    },
  },
  users: {
    settings: { admin: { page: false } },
  },
})
