import type { H3Event } from 'h3'
import type { SubscriptionsExportAudit } from './types'

/** Without `@frigear-nu/audit-log` there is nowhere to record the export. */
export async function subscriptionsRecordExport(_event: H3Event, _audit: SubscriptionsExportAudit): Promise<null> {
  return null
}
