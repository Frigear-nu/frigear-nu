import type { H3Event } from 'h3'
import type { AdminAttentionResult } from '@frigear-nu/admin/api'

// "Form submissions that failed delivery" on the admin dashboard (`extendAdminAttention`): their webhook or email never
// arrived, so staff resend them from the submissions page.
export default async function formsFailedAttention(event: H3Event): Promise<AdminAttentionResult> {
  await authorize(event, 'forms:manage')
  const summary = await formsAdminSummary(event)
  return { count: summary.failed, to: formsFailedTo(summary) }
}
