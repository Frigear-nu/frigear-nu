import { idParams } from '@frigear-nu/module-kit/server'
import { operationWristbandsAccess } from '../../../../access'
import type { OperationWristbandImportResult } from '../../../../../types'

// Imports wristbands from a CSV (`email` or `userId`, or a column the app finds people by through
// `operations:wristbands:identities`; `number`; `nfcUid` optional; at most 5,000 rows).
// A dry run (the default) classifies every row; `dryRun: false` writes only the `create` and `replace` rows and answers
// the same classification with `applied`.
export default defineEventHandler(async (event): Promise<OperationWristbandImportResult> => {
  const permission = operationWristbandsAccess.permissions.pii
  const principal = await authorize(event, permission)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const { csv, dryRun } = await readValidatedBody(event, operationWristbandImportSchema.parse)
  const operation = await getOperationOr404(id)
  await authorize(event, permission, operation)
  return await importOperationWristbands(id, csv, { dryRun, createdBy: Number(principal.user.id) || null, event })
})
