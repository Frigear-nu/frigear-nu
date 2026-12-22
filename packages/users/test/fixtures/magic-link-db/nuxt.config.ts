import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import MyModule from '../../../src/module'

// Borrowed from the base layer, as in the `locale-i18n` fixture.
const i18n = join(dirname(createRequire(new URL('../../../../base-layer/package.json', import.meta.url)).resolve('@nuxtjs/i18n/package.json')), 'dist/module.mjs')

export default defineNuxtConfig({
  modules: [
    i18n,
    '@nuxthub/core',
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
  },
  authentication: {
    settings: { magicLink: { cooldown: 3 }, verifyEmail: true },
  },
  i18n: {
    defaultLocale: 'da',
    locales: [{ code: 'da', language: 'da-DK' }, { code: 'en', language: 'en-GB' }],
    detectBrowserLanguage: false,
  },
  notify: {
    email: { driver: './server/utils/mail-driver' },
  },
})
