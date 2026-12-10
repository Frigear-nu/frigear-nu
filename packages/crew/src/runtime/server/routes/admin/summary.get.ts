import { crewAccess } from '../../../access'
import type { CrewAdminSummaryDto } from '../../../../types'

// Applications to decide on and people on a waiting list, in every operation, for the admin dashboard. `crew:manage`
// (no record policy, so every operation's crew counts).
export default defineEventHandler(async (event): Promise<CrewAdminSummaryDto> => {
  await authorize(event, crewAccess.permissions.manage)
  return cachedCrewAdminSummary()
})
