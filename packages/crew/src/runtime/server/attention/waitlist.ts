import type { H3Event } from 'h3'
import type { AdminAttentionResult } from '@frigear-nu/admin/api'
import { crewAccess } from '../../access'

// "People on a crew waiting list" on the admin dashboard (`extendAdminAttention`).
export default async function crewWaitlistAttention(event: H3Event): Promise<AdminAttentionResult> {
  await authorize(event, crewAccess.permissions.manage)
  const summary = await crewAdminSummaryOnce(event)
  return { count: summary.waitlisted, to: crewAdminSummaryTo(summary, 'waitlisted') }
}
