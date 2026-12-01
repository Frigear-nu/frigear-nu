import type { FormField, PhoneConfig } from '../../types'
import {
  defaultPhoneCountry as pickPhoneCountry,
  parsePhone as splitPhone,
  phoneCountries as offeredPhoneCountries,
  phoneIssue as internationalPhoneIssue,
} from '@frigear-nu/ui/phone'

// The phone helpers live in `@frigear-nu/ui/phone` (shared with the profile and admin user forms); these wrap them
// for a field's `PhoneConfig`.
export { allPhoneCountries, composePhone, countryName, isPhoneCountry } from '@frigear-nu/ui/phone'
export type { PhoneCountry } from '@frigear-nu/ui/phone'

export const DEFAULT_PHONE_COUNTRY = 'DK'

/** Whether the field collects its phone number with a separate country selector. */
export const isCountryPhone = (field: Pick<FormField, 'type' | 'phone'>) => field.type === 'tel' && field.phone?.mode === 'country'

/** The countries a phone field offers, in the order of its `countries` allow-list (unknown codes dropped), or every country. */
export const phoneCountries = (config?: PhoneConfig) => offeredPhoneCountries(config?.countries)

/** The preselected country: `defaultCountry` when offered, else Denmark when offered, else the first one offered. */
export const defaultPhoneCountry = (config?: PhoneConfig): string =>
  pickPhoneCountry(config?.countries, [config?.defaultCountry, DEFAULT_PHONE_COUNTRY])

/**
 * Splits a stored value back into country and national digits. Among the offered countries the longest
 * matching dialing code wins; `preferred` wins between countries sharing that code (`+1`, `+44`, ...).
 */
export const parsePhone = (value: string, config?: PhoneConfig, preferred?: string) =>
  splitPhone(value, config?.countries, preferred ?? defaultPhoneCountry(config), preferred)

/** Why a value is not an acceptable phone number for the field, or `undefined` when it is. */
export function phoneIssue(field: Pick<FormField, 'phone'>, value: string): 'format' | 'country' | undefined {
  if (field.phone?.mode !== 'country') return /^[+()\d\s-]{5,}$/.test(value) ? undefined : 'format'
  return internationalPhoneIssue(value, field.phone.countries)
}
