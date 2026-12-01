import { created, idParams } from '@frigear-nu/module-kit/server'
import { operationWristbandsAccess } from '../../../../access'
import type { OperationWristbandDto } from '../../../../../types'

// Gives a person a wristband at the operation. A person wears one band per operation: with `replace: true` their active
// band becomes `lost`, otherwise 409 `wristband_active_exists`. 409 `wristband_number_taken` / `wristband_nfc_taken`
// when another band of the operation has the number or the UID, unless `force: true` takes them over (that band is
// released: revoked when it was active, see `createOperationWristband`). `source: 'station'` marks a band staff paired in the
// app after scanning the person's Frigear ID.
export default defineEventHandler(async (event): Promise<OperationWristbandDto> => {
  const permission = operationWristbandsAccess.permissions.pii
  const principal = await authorize(event, permission)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const body = await readValidatedBody(event, operationWristbandCreateSchema.parse)
  const operation = await getOperationOr404(id)
  await authorize(event, permission, operation)
  const row = await createOperationWristband({
    operationId: id,
    userId: body.userId,
    number: body.number,
    nfcUid: body.nfcUid ?? null,
    note: body.note ?? null,
    replace: body.replace,
    force: body.force,
    source: body.source,
    createdBy: Number(principal.user.id) || null,
  })
  return created(event, await operationWristbandDto(row))
})
