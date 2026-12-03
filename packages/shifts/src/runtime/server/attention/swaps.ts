import type { H3Event } from 'h3'
import type { AdminAttentionResult } from '@frigear-nu/admin/api'
import { shiftsAccess } from '../../access'

// "Open shift swap requests" on the admin dashboard (`extendAdminAttention`): swaps nobody has taken yet.
export default async function shiftsSwapsAttention(event: H3Event): Promise<AdminAttentionResult> {
  await authorize(event, shiftsAccess.permissions.manage)
  const summary = await shiftsAdminSummaryOnce(event)
  return { count: summary.openSwaps, to: shiftsAdminSummaryTo(summary, 'openSwaps') }
}
