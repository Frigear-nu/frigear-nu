import { shiftsAccess } from '../../../access'
import type { ShiftsAdminSummaryDto } from '../../../../types'

// Swap requests and the shifts of the next 7 days that still need people, in every operation, for the admin
// dashboard. `shifts:manage`, without a record: staff manage every operation's shifts.
export default defineEventHandler(async (event): Promise<ShiftsAdminSummaryDto> => {
  await authorize(event, shiftsAccess.permissions.manage)
  return cachedShiftsAdminSummary()
})
