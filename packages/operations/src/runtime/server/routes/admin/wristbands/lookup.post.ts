import { idParams } from '@frigear-nu/module-kit/server'
import { operationWristbandsAccess } from '../../../../access'
import type { OperationWristbandLookupDto } from '../../../../../types'

// Whose band a chip is at the operation: staff tap a wristband at the pairing station to see its holder, or learn it is
// not assigned and pair it. Found by the UID's hash (`findOperationWristband`), any status. A POST, so the UID stays out
// of URLs and logs. 400 for a missing or malformed UID.
export default defineEventHandler(async (event): Promise<OperationWristbandLookupDto> => {
  const permission = operationWristbandsAccess.permissions.pii
  await authorize(event, permission)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const { nfcUid } = await readValidatedBody(event, operationWristbandLookupSchema.parse)
  const operation = await getOperationOr404(id)
  await authorize(event, permission, operation)
  const row = await findOperationWristband(id, { nfcUid: nfcUid! })
  return { wristband: row ? await operationWristbandDto(row) : null }
})
