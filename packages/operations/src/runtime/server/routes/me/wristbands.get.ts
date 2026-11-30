import { operationWristbandsAccess } from '../../../access'
import type { MyOperationWristbandDto } from '../../../../types'

// The caller's active wristbands, one per operation that is not archived, with the operation: what "My wristband" on
// the dashboard shows. Only the caller's own bands, and only the last 4 characters of a UID.
export default defineEventHandler(async (event): Promise<MyOperationWristbandDto[]> => {
  const principal = await authorize(event, operationWristbandsAccess.permissions.me)
  return await listMyOperationWristbands(Number(principal.user.id))
})
