import { apiError } from '@frigear-nu/module-kit/server'
import type { H3Event } from 'h3'
import drivers from '#forms/company-lookup-drivers'
import type { Company, CompanyLookupContext, CompanyLookupCountry, CompanyLookupDriver, CompanyQuery } from '../../../types'

const DAY = 60 * 60 * 24

// Register answers change rarely: cache them for a day, per country. Empty answers are not kept, so a company
// registered today is found on the next lookup.
const cached = new Map<CompanyLookupCountry, (query: CompanyQuery) => Promise<Company[]>>()

function cachedDriver(country: CompanyLookupCountry, driver: CompanyLookupDriver) {
  let lookup = cached.get(country)
  if (!lookup) {
    lookup = cachedFunction(
      async (query: CompanyQuery): Promise<Company[]> => {
        if (query.number) {
          const company = await driver.lookup(query.number)
          return company ? [company] : []
        }
        return (await driver.search(query.name!) ?? []).slice(0, 10)
      },
      {
        name: `forms-company-${country.toLowerCase()}`,
        getKey: (query: CompanyQuery) => query.number ?? `name:${query.name!.toLowerCase()}`,
        maxAge: DAY,
        validate: entry => !!entry.value?.length,
      },
    )
    cached.set(country, lookup)
  }
  return lookup
}

/** The answer of the country's driver (`custom` has none: only the `forms:company:lookup` hook answers). */
async function companyDriverResults(query: CompanyQuery): Promise<Company[]> {
  const driver = drivers[query.country]
  if (!driver) return []
  try {
    return await cachedDriver(query.country, driver)(query)
  }
  catch (cause) {
    console.error(`[forms] Company lookup (${query.country}) failed:`, cause)
    throw apiError(502, 'company_register_unavailable', 'The company register could not be reached. Please try again.')
  }
}

/**
 * Looks companies up in a country's company register: one by number, or up to ten by the start of `query.name`.
 * The `forms:company:lookup` hook runs first and may answer (`ctx.results`) or enrich the driver's answer
 * (`ctx.driver()`).
 */
export async function lookupCompanies(event: H3Event, query: CompanyQuery): Promise<Company[]> {
  const ctx: CompanyLookupContext = { event, query, driver: () => companyDriverResults(query), results: undefined }
  await useNitroApp().hooks.callHook('forms:company:lookup', ctx)
  return ctx.results ?? await ctx.driver()
}
