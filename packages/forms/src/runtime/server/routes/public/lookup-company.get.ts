import { z } from 'zod'
import { notConfigured } from '@frigear-nu/module-kit/server'
import type { Company, CompanyQuery } from '../../../../types'
import { COMPANY_LOOKUP_COUNTRIES, isValidCompanyNumber, normalizeCompanyNumber } from '../../../utils/company'

// `?country=` plus `?number=` (checked locally, so a malformed number never reaches the register) or `?name=` (the
// start of a name).
const query = z.object({
  country: z.enum(COMPANY_LOOKUP_COUNTRIES),
  number: z.string().optional(),
  name: z.string().trim().min(2).max(100).optional(),
})
  .refine(q => (q.number === undefined) !== (q.name === undefined), 'Give either number or name.')
  .transform(q => q.number === undefined ? q : { ...q, number: normalizeCompanyNumber(q.country, q.number) })
  .refine(q => q.number === undefined || isValidCompanyNumber(q.country, q.number), {
    message: 'Not a valid company number for this country.',
    path: ['number'],
  })

/**
 * Public company register lookup for form fields with `lookup: { type: 'company' }`. Always an array: one company
 * for `number` (none when unknown), up to ten for `name`. Rate limited per client.
 */
export default defineEventHandler(async (event): Promise<Company[]> => {
  const { country, number, name } = await getValidatedQuery(event, query.parse)
  if (!useRuntimeConfig().forms.companyLookup.drivers[country]) throw notConfigured(`Company lookups are not enabled for ${country}.`)
  await enforceCompanyLookupRateLimit(event)
  return lookupCompanies(event, (number ? { country, number } : { country, name }) as CompanyQuery)
})
