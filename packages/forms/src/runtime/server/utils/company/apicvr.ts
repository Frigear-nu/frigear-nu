import type { Company, CompanyLookupDriver } from '../../../../types'

// apicvr.dk: a free, keyless JSON API over the Danish company register (CVR); the built-in driver for `DK` (docs: https://apicvr.dk/api-dokumentation/).

const BASE_URL = 'https://apicvr.dk/api/v1'
const SEARCH_LIMIT = 10
const TIMEOUT = 8000

/** The fields of an apicvr.dk company this driver reads; the API returns more. */
export type ApicvrCompany = {
  vat: number | string
  name: string
  /** Street, house number, floor and door on one line. */
  address?: string | null
  zipcode?: number | string | null
  city?: string | null
  /** e.g. `NORMAL`, `OPHØRT`, `UNDERKONKURS`. */
  status?: string | null
  /** `YYYY-MM-DD` once the company ceased. */
  enddate?: string | null
  bankrupt?: boolean | null
}

const statusOf = (error: unknown) => (error as { statusCode?: number } | null)?.statusCode

const ACTIVE_STATUSES = new Set(['NORMAL', 'AKTIV'])

/** Maps an apicvr.dk company to the shared result. Postal codes are kept as text, padded to four digits. */
export function mapApicvrCompany(company: ApicvrCompany): Company {
  const status = company.status?.trim().toUpperCase()
  return {
    country: 'DK',
    number: String(company.vat).padStart(8, '0'),
    name: company.name?.trim() ?? '',
    address: company.address?.trim() ?? '',
    postalCode: company.zipcode == null ? '' : String(company.zipcode).padStart(4, '0'),
    city: company.city?.trim() ?? '',
    active: !company.enddate && !company.bankrupt && (!status || ACTIVE_STATUSES.has(status)),
  }
}

/** One company by its 8-digit CVR number; `null` when the register has none. */
export async function apicvrLookup(number: string): Promise<Company | null> {
  try {
    const company = await $fetch<ApicvrCompany>(`${BASE_URL}/${encodeURIComponent(number)}`, { timeout: TIMEOUT })
    return company?.vat ? mapApicvrCompany(company) : null
  }
  catch (error) {
    if (statusOf(error) === 404) return null
    throw error
  }
}

/** Companies whose current name starts with `name`, at most ten. */
export async function apicvrSearch(name: string): Promise<Company[]> {
  try {
    const companies = await $fetch<ApicvrCompany[]>(`${BASE_URL}/search/company/${encodeURIComponent(name)}`, {
      query: { limit: SEARCH_LIMIT },
      timeout: TIMEOUT,
    })
    return (Array.isArray(companies) ? companies : []).slice(0, SEARCH_LIMIT).map(mapApicvrCompany)
  }
  catch (error) {
    if (statusOf(error) === 404) return []
    throw error
  }
}

export const apicvrDriver: CompanyLookupDriver = { lookup: apicvrLookup, search: apicvrSearch }
