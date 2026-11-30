import { describe, expect, it } from 'vitest'
import { formDefinitionSchema, isCompanyLookupCountry, isValidCompanyNumber, normalizeCompanyNumber, pruneReferences, renameFieldKey } from '../../src/runtime/utils'
import { mapApicvrCompany } from '../../src/runtime/server/utils/company/apicvr'
import type { ApicvrCompany } from '../../src/runtime/server/utils/company/apicvr'
import type { FieldLookup, FormDefinition, FormField } from '../../src/types'
import company from './fixtures/apicvr-company.json'

describe('Danish CVR numbers', () => {
  const normalizeCvr = (value: unknown) => normalizeCompanyNumber('DK', value)
  const isValidCvr = (value: unknown) => isValidCompanyNumber('DK', value)

  it('normalizes spaces, dots, dashes and a DK prefix', () => {
    expect(normalizeCvr('DK 12 34 56 74')).toBe('12345674')
    expect(normalizeCvr('dk12.34-5674')).toBe('12345674')
    expect(normalizeCvr(undefined)).toBe('')
  })

  it('accepts eight digits that pass the modulus 11 check', () => {
    expect(isValidCvr('12345674')).toBe(true)
    expect(isValidCvr('DK 22 22 22 28')).toBe(true)
  })

  it('rejects a wrong check digit, the wrong length, letters and a leading zero', () => {
    expect(isValidCvr('12345675')).toBe(false)
    expect(isValidCvr('1234567')).toBe(false)
    expect(isValidCvr('123456740')).toBe(false)
    expect(isValidCvr('1234567a')).toBe(false)
    expect(isValidCvr('00000000')).toBe(false)
    expect(isValidCvr('')).toBe(false)
  })
})

describe('lookup countries', () => {
  it('knows only the countries with a number check', () => {
    expect(isCompanyLookupCountry('DK')).toBe(true)
    expect(isCompanyLookupCountry('XX')).toBe(false)
    expect(isCompanyLookupCountry('toString')).toBe(false)
  })
})

describe('apicvr driver', () => {
  it('maps a company of the API to the shared result', () => {
    expect(mapApicvrCompany(company as ApicvrCompany)).toEqual({
      country: 'DK',
      number: '12345674',
      name: 'Example Holding ApS',
      address: 'Eksempelvej 12, 3. tv',
      postalCode: '0800',
      city: 'Høje Taastrup',
      active: true,
    })
  })

  it('marks ceased, bankrupt and dissolving companies as not active', () => {
    const base = company as ApicvrCompany
    expect(mapApicvrCompany({ ...base, status: 'OPHØRT', enddate: '2024-01-31' }).active).toBe(false)
    expect(mapApicvrCompany({ ...base, enddate: '2024-01-31' }).active).toBe(false)
    expect(mapApicvrCompany({ ...base, bankrupt: true }).active).toBe(false)
    expect(mapApicvrCompany({ ...base, status: 'UNDERKONKURS' }).active).toBe(false)
  })

  it('keeps missing address parts empty', () => {
    expect(mapApicvrCompany({ vat: 22222228, name: 'Bare ApS', address: null, zipcode: null, city: null })).toEqual({
      country: 'DK', number: '22222228', name: 'Bare ApS', address: '', postalCode: '', city: '', active: true,
    })
  })
})

const withLookup = (lookup: FormField['lookup'], extra: FormField[] = []): FormDefinition => ({
  mode: 'single',
  storage: 'db',
  steps: [{ id: 'main', fields: [
    { key: 'cvr', type: 'text', lookup },
    { key: 'company', type: 'text' },
    { key: 'street', type: 'textarea' },
    ...extra,
  ] }],
})

describe('lookup in the definition', () => {
  it('accepts a company lookup that fills other text fields', () => {
    expect(formDefinitionSchema.safeParse(withLookup({ type: 'company', country: 'DK', fill: { name: 'company', address: 'street' } })).success).toBe(true)
    expect(formDefinitionSchema.safeParse(withLookup({ type: 'company', country: 'DK' })).success).toBe(true)
  })

  it('rejects unknown types, unknown or non-text targets and lookups on other field types', () => {
    const issues = (definition: unknown) => formDefinitionSchema.safeParse(definition).error?.issues.map(issue => issue.message)
    expect(issues(withLookup({ type: 'vat' as 'company', country: 'DK' }))).toBeDefined()
    expect(issues(withLookup({ type: 'company', country: 'XX' as 'DK' }))).toBeDefined()
    expect(issues(withLookup({ type: 'company' } as FieldLookup))).toBeDefined()
    expect(issues(withLookup({ type: 'company', country: 'DK', fill: { city: 'missing' } }))).toEqual(['Unknown field "missing".'])
    expect(issues(withLookup({ type: 'company', country: 'DK', fill: { city: 'cvr' } }))).toEqual(['Unknown field "cvr".'])
    expect(issues(withLookup({ type: 'company', country: 'DK', fill: { postalCode: 'zip' } }, [{ key: 'zip', type: 'number' }]))).toEqual(['Lookups fill only text fields.'])
    const onNumber = withLookup(undefined, [{ key: 'num', type: 'number', lookup: { type: 'company', country: 'DK' } }])
    expect(issues(onNumber)).toEqual(['Lookups need a text field.'])
  })

  it('follows a renamed fill target and drops removed ones', () => {
    const definition = withLookup({ type: 'company', country: 'DK', fill: { name: 'company', address: 'street' } })
    const renamed = renameFieldKey(definition, { step: 0, index: 1 }, 'companyName')
    expect(renamed.steps[0]!.fields[0]!.lookup).toEqual({ type: 'company', country: 'DK', fill: { name: 'companyName', address: 'street' } })

    const removed = { ...definition, steps: [{ ...definition.steps[0]!, fields: definition.steps[0]!.fields.filter(f => f.key !== 'street') }] }
    expect(pruneReferences(removed).steps[0]!.fields[0]!.lookup).toEqual({ type: 'company', country: 'DK', fill: { name: 'company' } })
  })
})
