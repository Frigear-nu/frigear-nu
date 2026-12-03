import type { H3Event } from 'h3'
import type { SubscriptionsExportAudit } from './types'

/** Records the members export in `@frigear-nu/audit-log` (installed: `recordDownload` is its auto-imported util). */
export function subscriptionsRecordExport(event: H3Event, audit: SubscriptionsExportAudit) {
  return recordDownload(event, { action: 'subscriptions.members.exported', module: 'subscriptions', format: 'csv', ...audit })
}
