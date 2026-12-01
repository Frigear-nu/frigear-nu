// Company register numbers per country, shared by the app and the server. A country is supported once it has a
// number check here; its built-in driver (if any) lives in `server/utils/company/`.
import type { CompanyLookupCountry } from '../../types'

type NumberFormat = {
  /** The number without separators and country prefix, as the register writes it. */
  normalize: (value: string) => string
  /** Whether the normalized number has the country's length and check digit. */
  isValid: (number: string) => boolean
}

const CVR_WEIGHTS = [2, 7, 6, 5, 4, 3, 2, 1]
const ORGNR_WEIGHTS = [3, 2, 7, 6, 5, 4, 3, 2]

const weightedSum = (number: string, weights: number[]) =>
  weights.reduce((total, weight, index) => total + weight * Number(number[index]), 0)

const formats: Record<CompanyLookupCountry, NumberFormat> = {
  // Denmark, CVR: eight digits, not starting with 0, passing the register's modulus 11 check. Written with spaces,
  // dots, dashes or a leading `DK` (as VAT numbers are).
  DK: {
    normalize: value => value.replace(/^\s*dk/i, '').replace(/[\s.-]/g, ''),
    isValid: number => /^[1-9]\d{7}$/.test(number)
      && weightedSum(number, CVR_WEIGHTS) % 11 === 0,
  },
  // Norway, organisasjonsnummer: nine digits, the last a modulus 11 check digit (a remainder that would need 10 is
  // never issued). Written with spaces, dots, a leading `NO` and a trailing `MVA` (as VAT numbers are).
  NO: {
    normalize: value => value.replace(/^\s*no/i, '').replace(/mva\s*$/i, '').replace(/[\s.-]/g, ''),
    isValid: (number) => {
      if (!/^\d{9}$/.test(number)) return false
      const check = (11 - weightedSum(number, ORGNR_WEIGHTS) % 11) % 11
      return check !== 10 && check === Number(number[8])
    },
  },
}

/** The countries whose company numbers can be checked and looked up. */
export const COMPANY_LOOKUP_COUNTRIES = Object.keys(formats) as [CompanyLookupCountry, ...CompanyLookupCountry[]]

export const isCompanyLookupCountry = (value: unknown): value is CompanyLookupCountry =>
  typeof value === 'string' && Object.hasOwn(formats, value)

/** The number as the country's register writes it: `DK 12 34 56 78` -> `12345678`. */
export function normalizeCompanyNumber(country: CompanyLookupCountry, value: unknown): string {
  return formats[country].normalize(String(value ?? ''))
}

/** Whether the value, once normalized, is a well-formed company number of the country. */
export function isValidCompanyNumber(country: CompanyLookupCountry, value: unknown): boolean {
  return formats[country].isValid(normalizeCompanyNumber(country, value))
}
