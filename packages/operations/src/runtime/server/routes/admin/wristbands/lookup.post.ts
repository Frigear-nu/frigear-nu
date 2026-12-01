import { idParams } from '@frigear-nu/module-kit/server'
import { operationWristbandsAccess } from '../../../../access'
import type { OperationWristbandLookupDto } from '../../../../../types'

// Whose band a chip (`{ nfcUid }`) or a printed number (`{ number }`) is at the operation: staff tap a wristband at the
// pairing station to see its holder, or learn it is not assigned and pair it. Found by the value's hash
// (`findOperationWristband`), any status. A POST, so the value stays out of URLs and logs. 400 for a missing or
// malformed value.
export default defineEventHandler(async (event): Promise<OperationWristbandLookupDto> => {
  const permission = operationWristbandsAccess.permissions.pii
  await authorize(event, permission)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const body = await readValidatedBody(event, operationWristbandLookupSchema.parse)
  const operation = await getOperationOr404(id)
  await authorize(event, permission, operation)
  const row = await findOperationWristband(id, 'number' in body ? { number: body.number } : { nfcUid: body.nfcUid! })
  return { wristband: row ? await operationWristbandDto(row) : null }
})
