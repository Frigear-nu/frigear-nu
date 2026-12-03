import { z } from 'zod'
import { idParams } from '@frigear-nu/module-kit/server'
import { crewAccess } from '../../../access'

const querySchema = z.object({
  // The language of the team names; the request's language, else English.
  locale: z.string().trim().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/).max(20).optional(),
})

// A CSV of everyone taking part in an operation who opted out of photos or of tagging, for the people who take photos
// and post. Names, emails and photos of people: `crew:manage` on the operation and `crew:pii`.
export default defineEventHandler(async (event) => {
  await authorize(event, crewAccess.permissions.manage)
  await authorize(event, crewAccess.permissions.pii)
  const { operationId } = await getValidatedRouterParams(event, idParams('operationId').parse)
  const { locale } = await getValidatedQuery(event, querySchema.parse)
  const operation = await getOperationOr404(operationId)
  await authorize(event, crewAccess.permissions.manage, operation)

  const rows = await crewMediaOptOuts(operation.id, (locale ?? crewRequestLocale(event) ?? 'en').split('-')[0])
  setResponseHeaders(event, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': `attachment; filename="photo-opt-outs-${operation.slug.replace(/[^\w-]/g, '_')}.csv"`,
    'cache-control': 'no-store',
  })
  // Names, emails and photos of people go out: the download is recorded (the audit log keeps it when installed).
  await recordAction(event, 'crew.mediaOptOuts.exported', { target: { type: 'operation', id: operation.id }, data: { format: 'csv', rowCount: rows.length, filters: {} } })
  return crewMediaOptOutsCsv(rows, { origin: getRequestURL(event).origin })
})
