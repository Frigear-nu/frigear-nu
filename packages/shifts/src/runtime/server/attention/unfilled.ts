import type { H3Event } from 'h3'
import type { AdminAttentionResult } from '@frigear-nu/admin/api'
import { shiftsAccess } from '../../access'

// "Unfilled shifts in the next 7 days" on the admin dashboard (`extendAdminAttention`): shifts of published schedules
// with fewer people than they need.
export default async function shiftsUnfilledAttention(event: H3Event): Promise<AdminAttentionResult> {
  await authorize(event, shiftsAccess.permissions.manage)
  const summary = await shiftsAdminSummaryOnce(event)
  return { count: summary.unfilled, to: shiftsAdminSummaryTo(summary, 'unfilled') }
}
