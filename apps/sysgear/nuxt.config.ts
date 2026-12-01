// Frigear Sysgear: the app of a shared "BA phone" that sends and receives the website's text messages through its own
// SIM cards (`@frigear-nu/sms`'s `device` provider). A static Capacitor SPA on @frigear-nu/mobile. The phone holds one
// credential, its device token (`smd_…`, secure storage); an admin signs in (`@frigear-nu/auth` client mode, PKCE) only
// to pair it or unlock its settings, and is signed out again right after. Android sends and receives on its own (a
// local Kotlin plugin, `android/app/src/main/java/nu/frigear/sysgear/`); iOS can only assist (see AGENTS.md).
import { fileURLToPath } from 'node:url'
import { appId, appName, callbackPath, clientId, scopes } from './identity'

export default defineNuxtConfig({
  // Mobile first: the modules after it see a client-only app.
  modules: ['@nuxt/eslint', '@nuxt/ui', '@nuxtjs/i18n', '@frigear-nu/mobile', '@frigear-nu/ui'],

  devtools: { enabled: false },
  css: ['~/assets/css/main.css'],

  // NUXT_PUBLIC_SYSGEAR_PUSH=true registers the phone for push wake-ups (needs android/app/google-services.json and
  // the iOS push capability), baked in by `nuxt generate`. Without it the gateway polls.
  runtimeConfig: {
    public: {
      sysgear: { push: false },
    },
  },

  alias: {
    '@capacitor/browser': fileURLToPath(new URL('./app/utils/ephemeral-browser.ts', import.meta.url)),
  },

  compatibilityDate: '2026-06-30',

  // Only for "Sign in as admin". No guards: the app's own middleware (`middleware/paired.global.ts`) sends an unpaired
  // phone to /pair. The issuer and API come from NUXT_PUBLIC_AUTHENTICATION_CLIENT_ISSUER / _API_BASE in `.env`.
  // `prompt=login` and `max_age=0`: the admin signs in now, in person, never through an earlier session (an OAuth server
  // without support for them ignores them). The sign-in opens in a private browser session that keeps no cookies:
  // `@capacitor/browser` is replaced by the app's own (`app/utils/ephemeral-browser.ts`, see `alias`).
  authentication: {
    mode: 'client',
    client: {
      clientId,
      scopes,
      callbackPath,
      redirect: { login: '/pair', afterLogout: '/' },
      authorizationParams: { prompt: 'login', max_age: '0' },
      // The admin's tokens never reach storage: in memory for the one call, then revoked (`useAdminSignIn`).
      storage: 'memory',
    },
    settings: { pages: { login: false } },
  },

  eslint: {
    config: {
      stylistic: true,
    },
  },

  // Danish by default, as the website; English from Settings. No locale prefix: the app's paths are not URLs anyone sees.
  i18n: {
    strategy: 'no_prefix',
    detectBrowserLanguage: false,
    defaultLocale: 'da',
    locales: [
      { code: 'da', language: 'da-DK', name: 'Dansk', file: 'da.json' },
      { code: 'en', language: 'en-GB', name: 'English', file: 'en.json' },
    ],
  },

  // The phone is often offline: bundle the icons instead of fetching them from the Iconify API.
  icon: {
    clientBundle: {
      scan: { globInclude: ['**/*.{vue,ts}'] },
    },
  },

  mobile: {
    appId,
    appName,
    tabs: [
      { id: 'home', to: '/', label: 'Home', labelKey: 'app.tabs.home', icon: 'i-lucide-house', sfSymbol: 'house', sfSymbolActive: 'house.fill', order: 0 },
      { id: 'sms', to: '/sms', label: 'SMS', labelKey: 'app.tabs.sms', icon: 'i-lucide-message-square', sfSymbol: 'message', sfSymbolActive: 'message.fill', order: 1, match: ['/sms', '/sms/**'] },
      { id: 'settings', to: '/settings', label: 'Settings', labelKey: 'app.tabs.settings', icon: 'i-lucide-settings', sfSymbol: 'gearshape', sfSymbolActive: 'gearshape.fill', order: 2, match: ['/settings', '/settings/**'] },
    ],
  },
})
