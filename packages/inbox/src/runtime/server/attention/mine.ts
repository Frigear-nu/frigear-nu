import type { H3Event } from 'h3'
import type { AdminAttentionResult } from '@frigear-nu/admin/api'
import { inboxAccess } from '../../access'

// "Inbox messages assigned to you" on the admin dashboard (`extendAdminAttention`): open or pending threads waiting
// for the caller. Left out for a caller who reads no mailbox.
export default async function inboxMineAttention(event: H3Event): Promise<AdminAttentionResult> {
  const principal = await authorize(event, inboxAccess.permissions.read)
  const summary = await inboxThreadSummary(event, Number(principal.user.id))
  return summary.mailboxes ? { count: summary.mine, to: inboxAdminListTo('me') } : null
}
