import { useAppConfig } from '#imports'
import type { DateValue } from '../types'
import { appTimeZoneOf, formatDate, formatDateRange, formatDateTime, formatShortDate, formatShortDateTime, formatTime } from '../utils/format'
import { formatMoney } from '../shared/money'
import { useTranslatedLocale } from './useTranslatedLocales'

/**
 * The date and money formatters bound to the active locale (`@nuxtjs/i18n`'s when installed, otherwise `en`) and to
 * the app's time zone (`appConfig.frigearUi.timeZone`, e.g. `America/New_York`), so server and client render the
 * same text. Without a configured time zone the runtime's own is used, which differs between a UTC server and a
 * visitor's browser: set it in the host app.
 *
 * ```ts
 * const format = useFormat()
 * format.date(event.startsAt) // "15 Oct 2026"
 * format.date(event.startsAt, { weekday: 'long', day: 'numeric' }) // parts of the date replace the default style
 * format.shortDate(event.startsAt) // "15 Oct" this year, "15 Oct 2027" otherwise
 * format.money(15000, 'DKK') // "DKK 150.00"
 * ```
 */
export function useFormat() {
  const locale = useTranslatedLocale()
  const timeZone = appTimeZoneOf(useAppConfig())
  type Value = DateValue | null | undefined
  type Options = Intl.DateTimeFormatOptions
  const withZone = (options?: Options): Options => (timeZone ? { timeZone, ...options } : { ...options })

  return {
    locale,
    timeZone,
    date: (value: Value, options?: Options) => formatDate(value, locale.value, withZone(options)),
    dateTime: (value: Value, options?: Options) => formatDateTime(value, locale.value, withZone(options)),
    time: (value: Value, options?: Options) => formatTime(value, locale.value, withZone(options)),
    /** "3 Dec" in the current year (in the app's time zone), else "3 Dec 2027", in the locale's order. */
    shortDate: (value: Value) => formatShortDate(value, locale.value, { timeZone }),
    /** "3 Dec, 10:00" in the current year, else with the year. */
    shortDateTime: (value: Value) => formatShortDateTime(value, locale.value, { timeZone }),
    dateRange: (start: Value, end: Value, options?: Options) => formatDateRange(start, end, locale.value, withZone(options)),
    /** An amount in minor units (cents, øre) of `currency`. */
    money: (amount: number, currency: string) => formatMoney(amount, currency, locale.value),
  }
}
