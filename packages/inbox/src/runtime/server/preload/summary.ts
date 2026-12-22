import type { H3Event } from 'h3'
import { inboxAccess } from '../../access'
import type { InboxSummaryDto } from '../../../types'

/** The body of the module's own route and the dashboard preload's `inbox:summary`, so both always return the same thing. */
export default async function inboxSummary(event: H3Event): Promise<InboxSummaryDto> {
  const principal = await authorize(event, inboxAccess.permissions.read)
  return inboxThreadSummary(event, Number(principal.user.id))
}
