import { idParams } from '@frigear-nu/module-kit/server'
import { formsAccess } from '../../../access'
import { submissionCsv } from '../../../utils/csv'

export default defineEventHandler(async (event) => {
  await authorize(event, formsAccess.permissions.manage)
  await authorize(event, formsAccess.permissions.pii)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const row = await authorizeSubmissionRecord(event, id)
  setResponseHeaders(event, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': `attachment; filename="submission-${row.id.replace(/[^\w-]/g, '_')}.csv"`,
    'cache-control': 'no-store',
  })
  return submissionCsv(row.definitionSnapshot, row.answers, row.locale)
})
