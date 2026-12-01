import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { apiError } from '@frigear-nu/module-kit/server'
import { operationWristbandsAccess } from '../../../../access'
import type { OperationWristbandDto } from '../../../../../types'

// Takes an active band out of use: `lost` (reported lost) or `revoked` (taken back), recording who did it (`revokedBy`,
// with `revokedReason` = the status). It keeps its number and UID, so neither can be given to someone else at this
// operation. 409 `wristband_not_active` for a band that is not active.
export default defineEventHandler(async (event): Promise<OperationWristbandDto> => {
  const permission = operationWristbandsAccess.permissions.pii
  const principal = await authorize(event, permission)
  const { id, wristbandId } = await getValidatedRouterParams(event, operationWristbandParams.parse)
  const { status } = await readValidatedBody(event, operationWristbandRevokeSchema.parse)
  const operation = await getOperationOr404(id)
  const existing = await getOperationWristbandOr404(id, wristbandId)
  await authorize(event, permission, operation)
  if (existing.status !== 'active') throw apiError(409, 'wristband_not_active', 'This wristband is not active.')

  const table = schema.operationWristbands
  const [row] = await db.update(table).set({ status, revokedAt: new Date(), revokedBy: Number(principal.user.id) || null, revokedReason: status }).where(eq(table.id, existing.id)).returning()
  return await operationWristbandDto(row!)
})
