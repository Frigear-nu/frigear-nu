import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { operationWristbandsAccess } from '../../../../access'
import type { OperationWristbandDto } from '../../../../../types'

// Edits a band's number, NFC UID or note (typos, a chip read later). The person and the status stay: replace or revoke
// the band for those. 409 `wristband_number_taken` / `wristband_nfc_taken` like the create route.
export default defineEventHandler(async (event): Promise<OperationWristbandDto> => {
  const permission = operationWristbandsAccess.permissions.pii
  await authorize(event, permission)
  const { id, wristbandId } = await getValidatedRouterParams(event, operationWristbandParams.parse)
  const patch = await readValidatedBody(event, operationWristbandPatchSchema.parse)
  const operation = await getOperationOr404(id)
  const existing = await getOperationWristbandOr404(id, wristbandId)
  await authorize(event, permission, operation)

  const values: { number?: string, nfcUid?: string | null, note?: string | null } = {}
  if (patch.number !== undefined && patch.number !== existing.number) values.number = patch.number
  if (patch.nfcUid !== undefined && patch.nfcUid !== existing.nfcUid) values.nfcUid = patch.nfcUid
  if (patch.note !== undefined && patch.note !== existing.note) values.note = patch.note
  if (!Object.keys(values).length) return await operationWristbandDto(existing)

  await assertOperationWristbandFree(id, values, existing.id)
  const table = schema.operationWristbands
  try {
    const [row] = await db.update(table).set(values).where(eq(table.id, existing.id)).returning()
    return await operationWristbandDto(row!)
  }
  catch (error) {
    return await rethrowOperationWristbandConflict(error, id, values, existing.id)
  }
})
