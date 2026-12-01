import { operationWristbandsAccess } from '../../../access'
import type { OperationWristbandRegisterOption } from '../../../../types'

// The operations the caller may register their own wristband for: the current ones they take part in (not wrapped up
// or archived, and not ended), each with the band they wear there already (its last 4 characters), or `null`.
export default defineEventHandler(async (event): Promise<OperationWristbandRegisterOption[]> => {
  const principal = await authorize(event, operationWristbandsAccess.permissions.register)
  return await listOperationWristbandRegisterOptions(event, Number(principal.user.id))
})
