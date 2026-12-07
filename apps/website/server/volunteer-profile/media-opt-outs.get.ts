import { db, schema } from '@nuxthub/db'
import { and, asc, eq, or } from 'drizzle-orm'
import { z } from 'zod'
import { idParams } from '@frigear-nu/module-kit/server'
import { mediaOptOutPeople, mediaOptOutsCsv } from './media-opt-outs-csv'
import type { MediaOptOutQueryRow } from './media-opt-outs-csv'

const querySchema = z.object({
  // The language of the team names; the request's language, else English.
  locale: z.string().trim().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/).max(20).optional(),
})

// `GET /api/admin/crew/operations/:operationId/media-opt-outs` (registered by `modules/volunteer-profile.ts`): a CSV of
// everyone taking part in an operation (`crewTakesPart`: approved crew and people added in teams) who opted out of
// photos or of tagging, for the people who take photos and post. Names, emails and photos of people: `crew:manage` on
// the operation and `crew:pii`.
export default defineEventHandler(async (event) => {
  await authorize(event, 'crew:manage')
  await authorize(event, 'crew:pii')
  const { operationId } = await getValidatedRouterParams(event, idParams('operationId').parse)
  const { locale } = await getValidatedQuery(event, querySchema.parse)
  const operation = await getOperationOr404(operationId)
  await authorize(event, 'crew:manage', operation)

  const rows: MediaOptOutQueryRow[] = await db.select({
    userId: schema.users.id,
    name: schema.users.name,
    nickname: schema.users.nickname,
    email: schema.users.email,
    avatar: schema.users.avatar,
    photoOptOut: schema.users.photoOptOut,
    tagOptOut: schema.users.tagOptOut,
    teamName: schema.teams.name,
  }).from(schema.teamMembers)
    .innerJoin(schema.teams, eq(schema.teamMembers.teamId, schema.teams.id))
    .innerJoin(schema.users, eq(schema.users.id, schema.teamMembers.userId))
    .where(and(
      eq(schema.teams.ownerType, 'operation'),
      eq(schema.teams.ownerId, operation.id),
      crewTakesPart(),
      or(eq(schema.users.photoOptOut, true), eq(schema.users.tagOptOut, true)),
    ))
    .orderBy(asc(schema.users.name), asc(schema.users.id), asc(schema.teams.id))
  const people = mediaOptOutPeople(rows, (locale ?? crewRequestLocale(event) ?? 'en').split('-')[0])

  setResponseHeaders(event, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': `attachment; filename="photo-opt-outs-${operation.slug.replace(/[^\w-]/g, '_')}.csv"`,
    'cache-control': 'no-store',
  })
  // Names, emails and photos of people go out: the download is in the audit log (its label: `i18n/locales`).
  await crewRecordDownload(event, { action: 'crew.mediaOptOuts.exported', format: 'csv', rowCount: people.length, target: { type: 'operation', id: operation.id } })
  return mediaOptOutsCsv(people, { origin: getRequestURL(event).origin })
})
