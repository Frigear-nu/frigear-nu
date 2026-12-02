import { describe, expect, it } from 'vitest'
import { buildFormSchema, parseFormDefinition } from '@frigear-nu/forms/utils'
import { projectApplicationForm } from '../forms'

const definition = parseFormDefinition(projectApplicationForm.definition)
const organizationStep = definition.steps.findIndex(step => step.id === 'organizationInfo')
const aboutStep = definition.steps.findIndex(step => step.id === 'organizationAbout')
const financialStep = definition.steps.findIndex(step => step.id === 'financialInfo')

describe('project funding application', () => {
  it('keeps the annual budget and a zero staff count without requiring other financial patrons', () => {
    const organization = {
      organizationName: 'Example Organisation',
      organizationNumber: '12345678',
      organizationAddressStreet: 'Example Street 1',
      organizationAddressPostcode: '4000',
      organizationAddressCity: 'Roskilde',
      accountableParties: 'Jane Doe',
      organizationEmail: 'info@example.org',
      paidStaffAmount: 0,
    }
    const finances = { bankName: 'Example Bank', regNr: '1234', accountNumber: '1234567890', annualBudget: 0, ownContribution: 0 }

    expect(buildFormSchema(definition, organization, { stepIndex: organizationStep }).parse(organization)).toHaveProperty('paidStaffAmount', 0)
    expect(buildFormSchema(definition, finances, { stepIndex: financialStep }).parse(finances)).toEqual(finances)
  })

  it('accepts a domain with or without a scheme and rejects non-domain website values', () => {
    const schema = buildFormSchema(definition, {}, { stepIndex: aboutStep })
    const answers = { organizationAbout: 'Run by volunteers.' }
    expect(schema.safeParse(answers).success).toBe(true)
    expect(schema.safeParse({ ...answers, organizationWebsite: 'forening.dk' }).success).toBe(true)
    expect(schema.safeParse({ ...answers, organizationWebsite: 'https://www.example.org/' }).success).toBe(true)
    expect(schema.safeParse({ ...answers, organizationWebsite: 'localhost' }).success).toBe(false)
    expect(schema.safeParse({ ...answers, organizationWebsite: 'info@example.org' }).success).toBe(false)
  })
})
