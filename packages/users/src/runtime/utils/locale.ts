// The language rule of `@frigear-nu/users`, framework free so the server schemas, the profile page and other modules
// share it.
import { localizePath } from '@frigear-nu/module-kit/locale-path'
import type { LocaleRouting } from '@frigear-nu/module-kit/locale-path'

/** The longest language tag stored on a user. */
export const USER_LOCALE_MAX_LENGTH = 20

/** A short BCP-47 language tag: a 2-3 letter language and up to two subtags (`da`, `en-GB`, `zh-Hant-TW`). */
export const USER_LOCALE_PATTERN = /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,2}$/i

/**
 * `value` as `users.locale` stores it, or `null` when it is not a language the app accepts. With `known` (the app's
 * i18n locale codes) only those count, matched without regard to case and returned as the app spells them. Without
 * them, any short BCP-47 tag counts (`USER_LOCALE_PATTERN`), as given.
 */
export function normalizeUserLocale(value: unknown, known: readonly string[] = []): string | null {
  if (typeof value !== 'string') return null
  const tag = value.trim()
  if (!tag || tag.length > USER_LOCALE_MAX_LENGTH) return null
  if (known.length) return known.find(code => code.toLowerCase() === tag.toLowerCase()) ?? null
  return USER_LOCALE_PATTERN.test(tag) ? tag : null
}

/** `path` (query and hash included) as `locale` shows it: its locale prefix replaced by that of `locale`, if it has one. */
export function pathInLocale(path: string, locale: string, routing: LocaleRouting): string {
  const pathname = path.split(/[?#]/)[0]!
  const rest = path.slice(pathname.length)
  const [, first = '', ...segments] = pathname.split('/')
  const unprefixed = routing.locales.includes(first) ? `/${segments.join('/')}` : pathname
  const localized = localizePath(unprefixed || '/', locale, routing)
  // The site's root in another locale is `/en`, not `/en/`.
  return `${unprefixed === '/' && localized !== '/' ? localized.replace(/\/$/, '') : localized}${rest}`
}

/**
 * Where a signed-in user who asks for `path` goes instead to read it in their saved language (`users.locale`), or
 * `null` to stay. Only a path without a locale prefix moves: it is in the default locale because nobody chose one, while
 * `/en/...` was chosen by whoever wrote the link. So a user of the default locale never moves, nor does anyone under
 * `prefix` (every path names its locale) or `no_prefix` (none does).
 */
export function userLocaleRedirect(path: string, saved: unknown, routing: LocaleRouting | null | undefined): string | null {
  if (routing?.strategy !== 'prefix_except_default' && routing?.strategy !== 'prefix_and_default') return null
  const locale = normalizeUserLocale(saved, routing.locales)
  if (!locale || !routing.locales.length || locale === routing.defaultLocale) return null
  if (routing.locales.includes(path.split(/[?#]/)[0]!.split('/')[1] ?? '')) return null
  return pathInLocale(path, locale, routing)
}
