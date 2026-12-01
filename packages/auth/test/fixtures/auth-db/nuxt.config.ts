import { fileURLToPath } from 'node:url'
import { registerPreloadProvider, servePreloadArea } from '@frigear-nu/module-kit/utils'
import MyModule from '../../../src/module'
import { addAuthResolver, addRole, setRoleProvider } from '../../../src/runtime/utils/build'

const preload = (name: string) => fileURLToPath(new URL(`./preload/${name}`, import.meta.url))

export default defineNuxtConfig({
  modules: [
    '@nuxthub/core',
    MyModule,
    // The preload of two areas (`tokens.test.ts`): a shared provider, two that check the caller, one that fails, and
    // one in another area. Module Kit serves them; Auth's checks run inside the providers.
    (_options, nuxt) => {
      servePreloadArea(nuxt, { area: 'home' })
      servePreloadArea(nuxt, { area: 'staff' })
      registerPreloadProvider(nuxt, { area: 'home', key: 'test:news', handler: preload('news') })
      registerPreloadProvider(nuxt, { area: 'home', key: 'test:profile', handler: preload('profile') })
      registerPreloadProvider(nuxt, { area: 'home', key: 'test:events', handler: preload('events') })
      registerPreloadProvider(nuxt, { area: 'home', key: 'test:broken', handler: preload('broken') })
      registerPreloadProvider(nuxt, { area: 'staff', key: 'test:admin', handler: preload('profile') })
      // A host resolver that maps its token to a user without the store (`tokens.test.ts`, missing stored user).
      addAuthResolver(nuxt, { name: 'ghost', prefix: 'ghost_', resolver: fileURLToPath(new URL('./server/resolvers/ghost', import.meta.url)) })
      // A device resolver: `device_<id>` tokens are user-less devices (`tokens.test.ts`, devices).
      addAuthResolver(nuxt, { name: 'device', prefix: 'device_', resolver: fileURLToPath(new URL('./server/resolvers/device', import.meta.url)) })
      // Roles without `@frigear-nu/authorization`: an admin role, and a provider reading the test user's `role`.
      addRole(nuxt, { name: 'admin', label: 'Admin', grant: ['*'], source: 'host' })
      setRoleProvider(nuxt, { path: fileURLToPath(new URL('./server/roles/provider', import.meta.url)) })
    },
  ],
  runtimeConfig: {
    // Seals the session cookie; `tokens.test.ts` derives the same key to seal a session of its own.
    appSecret: 'a-test-only-app-secret-at-least-32-characters',
  },
  // Enforced by auth's middleware (`tokens.test.ts`, route rules).
  routeRules: {
    '/api/test/admin-only': { permission: 'events:admin' },
    '/api/test/signed-in': { authenticated: true },
  },
  hub: {
    db: {
      dialect: 'sqlite',
      driver: 'libsql',
      applyMigrationsDuringBuild: false,
    },
  },
  authentication: {
    userStore: './server/utils/user-store',
    // Registration (no password reset, so no table of its own) for the `auth:user:created` test.
    settings: { password: true, passwordReset: false },
    permissions: [
      { name: 'events:read', description: 'Read events', implicit: true },
      { name: 'events:write', description: 'Change events', implicit: true },
      { name: 'events:admin', description: 'Administer events' },
      { name: 'account:delete', description: 'Delete your account', sessionOnly: true },
      { name: 'events:device', description: 'Act as a paired device', device: true },
    ],
  },
})
