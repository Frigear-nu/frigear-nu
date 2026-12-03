import type { H3Event } from 'h3'
import type { AdminAttentionResult } from '@frigear-nu/admin/api'
import { shiftsAccess } from '../../access'

// "Shift swaps waiting for approval" on the admin dashboard (`extendAdminAttention`): accepted swaps in schedules where
// a lead or staff approves them.
export default async function shiftsApprovalsAttention(event: H3Event): Promise<AdminAttentionResult> {
  await authorize(event, shiftsAccess.permissions.manage)
  const summary = await shiftsAdminSummaryOnce(event)
  return { count: summary.pendingApproval, to: shiftsAdminSummaryTo(summary, 'pendingApproval') }
}
