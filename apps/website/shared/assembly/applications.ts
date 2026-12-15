export const assemblyFormSlugs = {
  applications: 'project-application',
  applicants: 'board-member-application',
} as const

export type AssemblyApplicationKind = keyof typeof assemblyFormSlugs

export function assemblyApplicationKind(slug: string): AssemblyApplicationKind | undefined {
  if (slug === assemblyFormSlugs.applications) return 'applications'
  if (slug === assemblyFormSlugs.applicants) return 'applicants'
}

export type AssemblyMedia = { src: string, type: 'image' | 'logo-pdf' }

export interface FundingApplicationCard {
  id: string
  name: string
  cvr: string | null
  project: string | null
  requestedAmount: number | null
  startDate: string | null
  endDate: string | null
  links: { label: string, url: string }[]
  media: AssemblyMedia[]
}

export interface BoardCandidateCard {
  id: string
  name: string
  avatar: string | null
  background: string | null
}

export type AssemblyApplicationsDto
  = | { kind: 'applications', items: FundingApplicationCard[] }
    | { kind: 'applicants', items: BoardCandidateCard[] }

export interface AssemblyPublicationDto {
  year: number | null
  suggestedYear: number
  hasDisclosure: boolean
}
