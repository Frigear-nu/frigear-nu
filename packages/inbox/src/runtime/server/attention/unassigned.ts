import type { H3Event } from 'h3'
import type { AdminAttentionResult } from '@frigear-nu/admin/api'
import { inboxAccess } from '../../access'

// "Unassigned inbox messages" on the admin dashboard (`extendAdminAttention`): open or pending threads nobody has
// picked up, linking to the thread list filtered to them. Left out for a caller who reads no mailbox.
export default async function inboxUnassignedAttention(event: H3Event): Promise<AdminAttentionResult> {
  const principal = await authorize(event, inboxAccess.permissions.read)
  const summary = await inboxThreadSummary(event, Number(principal.user.id))
  return summary.mailboxes ? { count: summary.unassigned, to: inboxAdminListTo('none') } : null
}
