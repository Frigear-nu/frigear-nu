# @frigear-nu/cookie-consent

A GDPR cookie consent banner for Nuxt apps. Visitors choose which categories of cookies they accept (`necessary`,
`analytics`, `marketing` by default) and can change their mind later; your code loads scripts only once their category
is granted. Every category except the required ones stays off until granted, and rejecting is as easy as accepting.
With `@frigear-nu/users` installed, a signed-in user's choice is also stored on their account as proof of consent.

## Quick Setup

Requires `@nuxt/ui` for the components. `@frigear-nu/users` (with `@nuxthub/core`) is optional.

```bash
pnpm add @frigear-nu/cookie-consent
```

```ts
export default defineNuxtConfig({
  modules: ['@nuxt/ui', '@frigear-nu/cookie-consent'],
  cookieConsent: {
    version: '1', // bump to ask everyone again
    policyUrl: { en: '/legal/gdpr', da: '/da/juridisk/gdpr' },
    categories: [
      { key: 'necessary', required: true },
      { key: 'analytics', label: 'Analytics', cookies: [{ name: '_ga', provider: 'Google', duration: '2 years' }] },
    ],
  },
})
```

```vue
<!-- app.vue: the banner inside UApp, and <CookieConsentManage /> in your footer -->
<UApp>
  <NuxtPage />
  <CookieConsentBanner />
</UApp>
```

With Users installed the module adds three `cookie_consent_*` columns to `users`: generate and commit a migration.

Other options: `cookieName` (default `cookie-consent`), `maxAge` (seconds, default 180 days), `excludeRoutes` (default
`['/authorize']`), `collapseOnScroll` (default `true`, 80 px), `policyLabel`, `persistToUser` (default `true` with
Users) and `icon` (default `lucide:cookie`). The consent version is your `version` plus a hash of the categories and
their cookies, so adding a category or cookie asks everyone again.

## Usage

```ts
// App: runs once `analytics` is granted; the returned function runs on withdrawal.
onCookieConsent('analytics', () => {
  const stop = startTracking()
  return () => stop()
})

const { isAllowed, acceptAll, rejectAll, save, reset, openPreferences } = useCookieConsent()
```

```ts
// Server (auto-imported)
if (hasCookieConsent(event, 'analytics')) { /* track */ }
getCookieConsent(event) // ConsentState | null (null = undecided or outdated)
```

The components `CookieConsentBanner`, `CookieConsentBannerActions`, `CookieConsentPreferences` and
`CookieConsentManage` can each be replaced by a component of the same name in your app.

A module that sets cookies adds its category or cookies from its `setup()`; lists are merged by `key`:

```ts
import { defineConsentCategory, extendCookieConsent } from '@frigear-nu/cookie-consent/utils'

extendCookieConsent(nuxt, {
  categories: [defineConsentCategory({ key: 'necessary', required: true, cookies: [{ name: 'stripe_mid', provider: 'Stripe', duration: '1 year' }] })],
})
```

Hooks: `cookie-consent:extend` and `cookie-consent:resolved` (build), `cookie-consent:change` and
`cookie-consent:ready` (app), `cookie-consent:saved` (Nitro). With Users, `GET` and `POST /api/cookie-consent`
(session only) read and store the signed-in user's choice. Strings are translated in `da` and `en`.

Full documentation: <https://docs.frigear.dev/modules/features/cookie-consent>.
