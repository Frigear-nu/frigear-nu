import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { noContent } from '@frigear-nu/module-kit/server'
import { operationWristbandsAccess } from '../../../../access'

// Deletes a band, for one added by mistake. A band that was worn is marked lost or revoked instead, so its number stays
// taken.
export default defineEventHandler(async (event) => {
  const permission = operationWristbandsAccess.permissions.pii
  await authorize(event, permission)
  const { id, wristbandId } = await getValidatedRouterParams(event, operationWristbandParams.parse)
  const operation = await getOperationOr404(id)
  const existing = await getOperationWristbandOr404(id, wristbandId)
  await authorize(event, permission, operation)
  await db.delete(schema.operationWristbands).where(eq(schema.operationWristbands.id, existing.id))
  return noContent(event)
})
