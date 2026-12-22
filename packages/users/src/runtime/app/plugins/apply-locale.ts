import type { LocaleRouting } from '@frigear-nu/module-kit/locale-path'
import { usersApi } from '../../utils/api'
import { normalizeUserLocale, pathInLocale, userLocaleRedirect } from '../../utils/locale'
import { $fetch, addRouteMiddleware, defineNuxtPlugin, navigateTo, useRouter, useRuntimeConfig, useUserSession, watch } from '#imports'

type I18n = {
  locale: { value: string }
  setLocale: (locale: string) => Promise<void>
}

/** A route's name without the locale `@nuxtjs/i18n` adds to it (`events___en` → `events`). */
const baseName = (name: unknown) => String(name ?? '').split('___')[0]

// Shows the site in the language a signed-in user saved (`users.locale`). A path without a locale prefix redirects to
// the saved locale's (`userLocaleRedirect`): on the server before anything renders, and on navigations in the browser.
// The session is already loaded there, so it costs no query. A language picked in the site's language menu
// (`users:locale:choose`) is saved, and one changed on the profile page switches the page. Only with `@nuxtjs/i18n`
// (`dependsOn` its plugin, as in `remember-locale.client`).
export default defineNuxtPlugin({
  name: 'users:apply-locale',
  dependsOn: ['i18n:plugin'],
  setup(nuxtApp) {
    const i18n = nuxtApp.$i18n as I18n | undefined
    const routing = (useRuntimeConfig().public.users as { localeRouting?: LocaleRouting | null } | undefined)?.localeRouting
    if (!i18n || !routing) return
    const router = useRouter()
    const { loggedIn, user, fetch: refreshSession } = useUserSession()
    const savedLocale = () => normalizeUserLocale((user.value as { locale?: unknown } | null)?.locale, routing.locales)
    // Picked in the menu but not in the session yet (still saving, or saving failed). Only ever set in the browser.
    let chosen: string | null = null

    /** `path` when it is the same page as `name`: a page without a version in the saved language stays as it is. */
    const samePage = (path: string | null, name: unknown) =>
      path && baseName(router.resolve(path).name) === baseName(name) ? path : null

    addRouteMiddleware('users-locale', (to) => {
      if (!loggedIn.value || !to.matched.length) return
      const path = samePage(userLocaleRedirect(to.fullPath, chosen ?? savedLocale(), routing), to.name)
      if (path) return navigateTo(path, { redirectCode: 302, replace: true })
    }, { global: true })

    if (import.meta.server) return

    // The language last stored from here, which the session may not have yet.
    let stored: string | null = null
    let saving = Promise.resolve()
    const save = async (locale: string) => {
      // Another one was picked meanwhile (that pick saves itself), or this is what the account has.
      if (chosen !== locale || !loggedIn.value) return
      if (locale === (stored ?? savedLocale())) {
        if (locale === savedLocale()) chosen = null
        return
      }
      try {
        await $fetch(usersApi.me.locale, { method: 'PUT', body: { locale }, keepalive: true })
        stored = locale
        if (chosen === locale) await refreshSession()
      }
      catch {
        // Not saved: the choice still holds until the page is loaded again.
      }
    }
    // Saves one pick after the other in the background: the menu switches the page at once, without waiting for it.
    nuxtApp.hook('users:locale:choose', (code: string) => {
      const locale = normalizeUserLocale(code, routing.locales)
      if (!loggedIn.value || !locale) return
      chosen = locale
      saving = saving.then(() => save(locale))
    })

    nuxtApp.hook('app:mounted', () => {
      // The session can arrive or change without a navigation: a cached page loads it late, a sign-in in place, the
      // profile page.
      watch([() => (user.value as { id?: unknown } | null)?.id, savedLocale], ([id, locale], [previousId, previous]) => {
        const picked = chosen
        chosen = null
        stored = null
        // The menu that picked it navigates itself.
        if (!id || !locale || locale === picked) return
        if (routing.strategy === 'no_prefix') {
          if (locale !== i18n.locale.value) void i18n.setLocale(locale)
          return
        }
        const { fullPath, name, matched } = router.currentRoute.value
        if (!matched.length) return
        // Changed by the user, so it also leaves a page whose path names another language. `prefix` paths always do.
        const changed = id === previousId && !!previous && previous !== locale
        const target = changed ? pathInLocale(fullPath, locale, routing) : userLocaleRedirect(fullPath, locale, routing)
        const path = samePage(target, name)
        if (path && path !== fullPath) void nuxtApp.runWithContext(() => navigateTo(path, { replace: true }))
      }, { immediate: true })
    })
  },
})
