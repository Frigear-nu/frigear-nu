import { operationWristbandsAccess } from '../../../../access'
import type { UserOperationWristbandDto } from '../../../../../types'

// Every wristband of one person across operations, newest first: the "Wristbands" tab of the admin user page
// (`extendUsersAdmin`, mounted at `/api/admin/users/:id/wristbands`). Needs the wristband permission, with the user as
// the target (action `view`, so no target protection).
export default defineEventHandler(async (event): Promise<UserOperationWristbandDto[]> => {
  const { target } = await loadUsersAdminTarget(event, 'view', { permission: operationWristbandsAccess.permissions.pii })
  return await listUserOperationWristbands(target.id)
})
