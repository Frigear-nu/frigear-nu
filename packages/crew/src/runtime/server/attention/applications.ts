import type { H3Event } from 'h3'
import type { AdminAttentionResult } from '@frigear-nu/admin/api'
import { crewAccess } from '../../access'

// "Crew applications to review" on the admin dashboard (`extendAdminAttention`): applications nobody has decided on.
export default async function crewApplicationsAttention(event: H3Event): Promise<AdminAttentionResult> {
  await authorize(event, crewAccess.permissions.manage)
  const summary = await crewAdminSummaryOnce(event)
  return { count: summary.applied, to: crewAdminSummaryTo(summary, 'applied') }
}
