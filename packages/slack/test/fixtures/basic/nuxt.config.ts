import MyModule from '../../../src/module'

// One fixture for the whole e2e suite: a bot-token workspace with Auth and a database, so account linking is on.
// Slack itself is faked by `server/plugins/fake-slack.ts`.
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
    slack: {
      signingSecret: 'test-signing-secret',
      botToken: 'xoxb-test-token',
    },
  },
  hub: {
    db: {
      dialect: 'sqlite',
      driver: 'libsql',
      applyMigrationsDuringBuild: false,
    },
  },
  slack: {
    manifestRoute: true,
    manifest: { name: 'Fixture bot', description: 'A test app.' },
  },
})
