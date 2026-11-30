import { apiError } from '@frigear-nu/module-kit/server'
import type { H3Event } from 'h3'
import type { Company, CompanyLookupContext, CompanyQuery } from '../../../types'
import { apicvrLookup, apicvrSearch } from './company/apicvr'

const DAY = 60 * 60 * 24

// Register answers change rarely: cache them for a day. Empty answers are not kept, so a company registered today is
// found on the next lookup.
const cachedApicvrLookup = cachedFunction(apicvrLookup, {
  name: 'forms-company-apicvr',
  getKey: (number: string) => number,
  maxAge: DAY,
  validate: entry => !!entry.value?.length,
})
const cachedApicvrSearch = cachedFunction(apicvrSearch, {
  name: 'forms-company-apicvr-search',
  getKey: (name: string) => name.toLowerCase(),
  maxAge: DAY,
  validate: entry => !!entry.value?.length,
})

/** Built-in drivers by name. Each answers for one country; the module option types say which. */
const builtInDrivers: Record<string, (query: CompanyQuery) => Promise<Company[]>> = {
  apicvr: query => query.number ? cachedApicvrLookup(query.number) : cachedApicvrSearch(query.name!),
}

/** The driver configured for the query's country (`custom` has none: only the `forms:company:lookup` hook answers). */
async function companyDriverResults(query: CompanyQuery): Promise<Company[]> {
  const driver = builtInDrivers[useRuntimeConfig().forms.companyLookup.drivers[query.country] ?? '']
  if (!driver) return []
  try {
    return await driver(query) ?? []
  }
  catch (cause) {
    console.error(`[forms] Company lookup (${query.country}) failed:`, cause)
    throw apiError(502, 'company_register_unavailable', 'The company register could not be reached. Please try again.')
  }
}

/**
 * Looks companies up in a country's company register: one by number, or those whose name starts with `query.name`.
 * The `forms:company:lookup` hook runs first and may answer (`ctx.results`) or enrich the driver's answer
 * (`ctx.driver()`).
 */
export async function lookupCompanies(event: H3Event, query: CompanyQuery): Promise<Company[]> {
  const ctx: CompanyLookupContext = { event, query, driver: () => companyDriverResults(query), results: undefined }
  await useNitroApp().hooks.callHook('forms:company:lookup', ctx)
  return ctx.results ?? await ctx.driver()
}
