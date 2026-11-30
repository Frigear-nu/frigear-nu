import { fileURLToPath } from 'node:url'
import { addRole, extendGrants, setRoleProvider } from '@frigear-nu/auth/utils'
import { extendNotificationTopics, setNotifyChoicesStore } from '@frigear-nu/notify/utils'
import SmsModule from '../../../src/module'

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))

// SMS with its database (`sms.database: 'auto'`, on with `hub.db`): database providers, paired phones, the outbox and
// inbound log, broadcasts, push to the phones (`@frigear-nu/push`) and the inbox `sms` channel. A config Twilio
// provider (faked, `server/plugins/fake-twilio.ts`) is the failover target.
export default defineNuxtConfig({
  modules: [
    '@nuxthub/core',
    '@frigear-nu/users',
    '@frigear-nu/push',
    '@frigear-nu/inbox',
    SmsModule,
    // Roles without `@frigear-nu/authorization`: the role follows the email domain (`server/roles/provider.ts`), and the
    // `role` grant kind lists those users (`grants/role.ts`).
    (_options, nuxt) => {
      addRole(nuxt, { name: 'admin', label: 'Admin', grant: [] })
      addRole(nuxt, { name: 'crew', label: 'Crew', grant: [] })
      setRoleProvider(nuxt, { path: here('./server/roles/provider') })
      extendGrants(nuxt, { kind: 'role', label: 'Role', server: here('./grants/role') })
      setNotifyChoicesStore(nuxt, here('./choices-store'))
      // Another module's topic, so `notifyUser` names its module (`shifts`) on the SMS.
      extendNotificationTopics(nuxt, [{ id: 'shifts.reminder', label: 'Shift reminders', channels: ['sms'], defaults: { email: false, sms: true, push: false } }])
    },
  ],
  runtimeConfig: {
    session: {
      password: 'a-test-only-session-password-at-least-32-chars',
    },
    sms: {
      // Test-only key for the sealed provider secrets.
      secretKey: 'a-test-only-sms-secret-key-of-32-characters',
    },
  },
  hub: {
    db: {
      dialect: 'sqlite',
      driver: 'libsql',
      applyMigrationsDuringBuild: false,
    },
  },
  inbox: {
    mailboxes: [{ key: 'texts', name: { da: 'SMS', en: 'Texts' }, grants: [{ kind: 'role', role: 'admin' }] }],
    retention: { cron: false },
  },
  sms: {
    // The tests run the tasks themselves (`POST /api/test/task`).
    cron: false,
    providers: {
      twilio: { type: 'twilio', name: 'Twilio', accountSid: 'ACtest', authToken: 'test-auth-token', numbers: '+4520000001', priority: 500 },
    },
  },
  users: {
    settings: { admin: { page: false } },
  },
})
