import { z } from 'zod'
import type { AssemblyMedia, BoardCandidateCard, FundingApplicationCard } from '../../shared/assembly/applications'

const dateAnswer = z.iso.date()
const otherSocial = z.array(z.object({ platform: z.string(), profile: z.string() }))
const socialFields = {
  organizationFacebook: 'Facebook',
  organizationInstagram: 'Instagram',
  organizationTikTok: 'TikTok',
  organizationYouTube: 'YouTube',
  organizationLinkedIn: 'LinkedIn',
}
const imageTypes = ['image/avif', 'image/gif', 'image/jpeg', 'image/png', 'image/webp']

export function assemblyMediaType(field: string, mime: string): AssemblyMedia['type'] | undefined {
  if (field !== 'logo' && field !== 'relevantImages') return
  if (imageTypes.includes(mime)) return 'image'
  if (field === 'logo' && mime === 'application/pdf') return 'logo-pdf'
}

function answerText(value: unknown): string | null {
  return typeof value === 'string' ? value.trim() || null : null
}

function answerUrl(value: unknown): URL | null {
  const text = answerText(value)
  const url = text && URL.parse(text)
  return url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url : null
}

function websiteUrl(value: unknown): URL | null {
  const text = answerText(value)
  if (!text) return null
  if (/^(?:[\w-]+\.)+[\w-]+\/?$/.test(text)) return answerUrl(`https://${text}`)
  return answerUrl(text)
}

function organizationLinks(answers: Record<string, unknown>): FundingApplicationCard['links'] {
  const links: FundingApplicationCard['links'] = []
  const website = websiteUrl(answers.organizationWebsite)
  if (website) links.push({ label: website.hostname, url: website.href })
  for (const [field, label] of Object.entries(socialFields)) {
    const url = answerUrl(answers[field])
    // Platforms can be prefilled with their bare base URL. A root URL with no profile identifier is just a placeholder.
    if (url && (url.pathname !== '/' || url.search)) links.push({ label, url: url.href })
  }
  const legacySocial = answerUrl(answers.organizationOtherSocialMedia)
  if (legacySocial) links.push({ label: legacySocial.hostname, url: legacySocial.href })
  const other = otherSocial.safeParse(answers.organizationOtherSocialMedia)
  if (other.success) {
    for (const entry of other.data) {
      const url = answerUrl(entry.profile)
      if (url) links.push({ label: entry.platform.trim() || url.hostname, url: url.href })
    }
  }
  return links.filter((link, index) => links.findIndex(other => other.url === link.url) === index)
}

export function toAssemblyFundingCard(
  row: { id: string, answers: Record<string, unknown> },
  media: AssemblyMedia[],
): FundingApplicationCard | null {
  const { answers } = row
  const name = answerText(answers.organizationName)
  if (!name) return null
  const amount = typeof answers.requestedAmount === 'number' ? Math.round(answers.requestedAmount * 100) : NaN
  return {
    id: row.id,
    name,
    cvr: answerText(answers.organizationNumber),
    project: answerText(answers.projectName),
    requestedAmount: Number.isSafeInteger(amount) && amount >= 0 ? amount : null,
    startDate: dateAnswer.safeParse(answers.projectStartDate).data ?? null,
    endDate: dateAnswer.safeParse(answers.projectEndDate).data ?? null,
    links: organizationLinks(answers),
    media,
  }
}

export function toAssemblyCandidateCard(row: { id: string, avatar: string | null, answers: Record<string, unknown> }): BoardCandidateCard | null {
  const name = answerText(row.answers.fullName)
  if (!name) return null
  return {
    id: row.id,
    name,
    avatar: answerUrl(row.avatar)?.href ?? null,
    background: answerText(row.answers.background),
  }
}
