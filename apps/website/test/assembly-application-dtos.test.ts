import { describe, expect, it } from 'vitest'
import { assemblyMediaType, toAssemblyCandidateCard, toAssemblyFundingCard } from '../server/utils/assembly-application-dtos'

const funding = {
  id: 'fsb_1',
  answers: {
    organizationName: ' Example Organisation ',
    organizationNumber: '01234567',
    organizationWebsite: 'example.dk',
    organizationFacebook: 'https://facebook.com/',
    organizationInstagram: 'https://instagram.com/example',
    organizationLinkedIn: 'javascript:alert(1)',
    organizationOtherSocialMedia: [{ platform: 'Mastodon', profile: 'https://social.example/@org' }],
    projectName: 'A new project',
    requestedAmount: 1250,
    projectStartDate: '2027-01-21',
    projectEndDate: 'not a date',
    organizationEmail: 'contact@example.dk',
    accountNumber: '1234567890',
    otherMedia: [{ name: 'detailed-budget.pdf' }],
  },
}

describe('assembly application cards', () => {
  it('only includes the funding fields members were told would be shared', () => {
    const media = [{ type: 'image' as const, src: '/api/assembly/media/fsf_1' }]
    expect(toAssemblyFundingCard(funding, media)).toEqual({
      id: funding.id,
      name: 'Example Organisation',
      cvr: '01234567',
      project: 'A new project',
      requestedAmount: 125000,
      startDate: '2027-01-21',
      endDate: null,
      links: [
        { label: 'example.dk', url: 'https://example.dk/' },
        { label: 'Instagram', url: 'https://instagram.com/example' },
        { label: 'Mastodon', url: 'https://social.example/@org' },
      ],
      media,
    })
  })

  it('includes legacy social links and tolerates missing project details', () => {
    expect(toAssemblyFundingCard({ id: 'fsb_old', answers: { organizationName: 'Example', organizationOtherSocialMedia: 'https://social.example/example' } }, [])).toEqual({
      id: 'fsb_old',
      name: 'Example',
      cvr: null,
      project: null,
      requestedAmount: null,
      startDate: null,
      endDate: null,
      links: [{ label: 'social.example', url: 'https://social.example/example' }],
      media: [],
    })
  })

  it('only includes name, profile avatar and background for candidates', () => {
    expect(toAssemblyCandidateCard({
      id: 'fsb_2',
      avatar: 'https://example.dk/avatar.png',
      answers: { fullName: 'Sam Example', background: 'Volunteer', phone: '12345678', email: 'sam@example.dk', attachments: [{ name: 'cv.pdf' }] },
    })).toEqual({ id: 'fsb_2', name: 'Sam Example', avatar: 'https://example.dk/avatar.png', background: 'Volunteer' })
  })

  it('admits only common raster images and PDF logos from the disclosed upload fields', () => {
    expect(assemblyMediaType('logo', 'image/png')).toBe('image')
    expect(assemblyMediaType('relevantImages', 'image/webp')).toBe('image')
    expect(assemblyMediaType('logo', 'application/pdf')).toBe('logo-pdf')
    expect(assemblyMediaType('logo', 'image/svg+xml')).toBeUndefined()
    expect(assemblyMediaType('relevantImages', 'application/pdf')).toBeUndefined()
    expect(assemblyMediaType('attachments', 'image/png')).toBeUndefined()
    expect(assemblyMediaType('otherMedia', 'image/png')).toBeUndefined()
  })
})
