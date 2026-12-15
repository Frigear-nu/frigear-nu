import type { H3Event } from 'h3'
import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'
import { forbidden, inChunks, notFound } from '@frigear-nu/module-kit/server'
import { hasActiveSubscription } from '@frigear-nu/subscriptions/utils'
import { z } from 'zod'
import { assemblyAccess } from '../../shared/assembly/access'
import { assemblyApplicationKind, assemblyFormSlugs } from '../../shared/assembly/applications'
import type { AssemblyApplicationKind, AssemblyApplicationsDto, AssemblyMedia } from '../../shared/assembly/applications'
import { assemblyMediaType, toAssemblyCandidateCard, toAssemblyFundingCard } from './assembly-application-dtos'

export const assemblyYearSchema = z.number().int().min(1900).max(9999)

export async function requireAssemblyMember(event: H3Event) {
  setResponseHeader(event, 'cache-control', 'private, no-store')
  setResponseHeader(event, 'x-robots-tag', 'noindex, nofollow')
  const { user } = await authorize(event, assemblyAccess.permissions.read)
  if (!await hasActiveSubscription(user.id)) throw forbidden('An active membership is required.')
}

export async function authorizeAssemblySubmission(event: H3Event, id: string) {
  const submission = await authorizeSubmissionRecord(event, id)
  if (!assemblyApplicationKind(submission.formSlug)) throw notFound('Assembly application not found.')
  return submission
}

const fundingFiles = () => inArray(schema.formSubmissionFiles.fieldKey, ['logo', 'relevantImages'])

export async function findAssemblyFundingFile(id: string) {
  const [file] = await db.select({
    fieldKey: schema.formSubmissionFiles.fieldKey,
    contentType: schema.formSubmissionFiles.contentType,
    pathname: schema.formSubmissionFiles.pathname,
  }).from(schema.formSubmissionFiles)
    .innerJoin(schema.formSubmissions, eq(schema.formSubmissions.id, schema.formSubmissionFiles.submissionId))
    .where(and(
      eq(schema.formSubmissionFiles.id, id),
      eq(schema.formSubmissions.formSlug, assemblyFormSlugs.applications),
      isNotNull(schema.formSubmissions.assemblyYear),
      fundingFiles(),
    )).limit(1)
  return file
}

export async function listAssemblyApplications(kind: AssemblyApplicationKind, year: number, locale: string): Promise<AssemblyApplicationsDto> {
  const submissions = schema.formSubmissions
  const where = and(eq(submissions.formSlug, assemblyFormSlugs[kind]), eq(submissions.assemblyYear, year))
  const sortByName = (a: { name: string, id: string }, b: { name: string, id: string }) => a.name.localeCompare(b.name, locale) || a.id.localeCompare(b.id)
  const columns = { id: submissions.id, answers: submissions.answers }
  if (kind === 'applicants') {
    const rows = await db.select({ ...columns, avatar: schema.users.avatar }).from(submissions)
      .leftJoin(schema.users, eq(schema.users.id, submissions.userId)).where(where)
    const items = rows.map(toAssemblyCandidateCard).filter(item => item !== null).sort(sortByName)
    return { kind, items }
  }
  const rows = await db.select(columns).from(submissions).where(where)
  const uploads = await inChunks(rows.map(row => row.id), ids => db.select({
    id: schema.formSubmissionFiles.id,
    submissionId: schema.formSubmissionFiles.submissionId,
    fieldKey: schema.formSubmissionFiles.fieldKey,
    contentType: schema.formSubmissionFiles.contentType,
  }).from(schema.formSubmissionFiles).where(and(inArray(schema.formSubmissionFiles.submissionId, ids), fundingFiles())).orderBy(schema.formSubmissionFiles.fieldKey, schema.formSubmissionFiles.id))
  const media = new Map<string, AssemblyMedia[]>()
  for (const file of uploads) {
    const type = assemblyMediaType(file.fieldKey, file.contentType)
    if (!type) continue
    const images = media.get(file.submissionId) ?? []
    images.push({ src: `/api/assembly/media/${file.id}`, type })
    media.set(file.submissionId, images)
  }
  const items = rows.map(row => toAssemblyFundingCard(row, media.get(row.id) ?? [])).filter(item => item !== null).sort(sortByName)
  return { kind, items }
}
