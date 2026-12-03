import { inboxAccess } from '../../../access'
import type { InboxSummaryDto } from '../../../../types'

// Counts for the dashboard items: open or pending threads nobody has, and those assigned to the caller, in the
// mailboxes they read and among the threads not hidden from them.
export default defineEventHandler(async (event): Promise<InboxSummaryDto> => {
  const principal = await authorize(event, inboxAccess.permissions.read)
  return inboxThreadSummary(event, Number(principal.user.id))
})
