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
      accountableParties: [
        { fullName: 'Jane Doe', email: 'jane@example.org' },
        { fullName: 'John Doe', email: 'john@example.org', phone: '+45 12345678' },
      ],
      organizationEmail: 'info@example.org',
      paidStaffAmount: 0,
    }
    const finances = { bankName: 'Example Bank', regNr: '1234', accountNumber: '1234567890', annualBudget: 0, ownContribution: 0 }

    const schema = buildFormSchema(definition, organization, { stepIndex: organizationStep })
    expect(definition.steps[organizationStep]?.fields.at(-1)?.key).toBe('accountableParties')
    expect(schema.parse(organization)).toEqual(organization)
    expect(schema.safeParse({ ...organization, accountableParties: [] }).success).toBe(false)
    expect(schema.safeParse({ ...organization, accountableParties: [{ fullName: 'Jane Doe' }] }).success).toBe(false)
    expect(buildFormSchema(definition, finances, { stepIndex: financialStep }).parse(finances)).toEqual(finances)

    const submission = {
      ...organization,
      ...finances,
      fullName: 'Jane Doe',
      email: 'jane@example.org',
      organizationAbout: 'Run by volunteers.',
      organizationOtherSocialMedia: [],
      projectName: 'Community Skatepark',
      requestedAmount: 25_000,
      projectStartDate: '2027-07-01',
      projectEndDate: '2027-08-31',
      logo: [{ name: 'logo.png', type: 'image/png', size: 1200 }],
      relevantImages: [{ name: 'skatepark.jpg', type: 'image/jpeg', size: 2000 }],
      threeLineOrgPitch: 'A new skatepark.',
      acceptTerms: true,
    }
    expect(definition.storage).toBe('db')
    expect(buildFormSchema(definition, submission).parse(submission)).toEqual(submission)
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

  it('offers social profile prefixes on demand and validates additional platforms as rows', () => {
    const fields = definition.steps[aboutStep]?.fields ?? []
    const about = { organizationAbout: 'Run by volunteers.' }
    const schema = buildFormSchema(definition, about, { stepIndex: aboutStep })
    expect(fields.filter(field => field.suggestedValue).map(field => [field.icon, field.suggestedValue])).toEqual([
      ['i-simple-icons-facebook', 'https://www.facebook.com/'],
      ['i-simple-icons-instagram', 'https://www.instagram.com/'],
      ['i-simple-icons-tiktok', 'https://www.tiktok.com/'],
      ['i-simple-icons-youtube', 'https://www.youtube.com/'],
      ['i-simple-icons-linkedin', 'https://www.linkedin.com/'],
    ])
    expect(fields.at(-1)?.key).toBe('organizationOtherSocialMedia')
    expect(schema.parse(about)).toEqual({ ...about, organizationOtherSocialMedia: [] })
    const organizationOtherSocialMedia = [{ platform: 'Mastodon', profile: '@club@example.org' }, { platform: 'Bluesky' }]
    expect(schema.parse({ ...about, organizationOtherSocialMedia })).toHaveProperty('organizationOtherSocialMedia', organizationOtherSocialMedia)
    expect(schema.safeParse({ ...about, organizationOtherSocialMedia: [{ profile: '@club@example.org' }] }).success).toBe(false)
  })
})
