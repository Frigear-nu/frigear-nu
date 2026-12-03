import type { H3Event } from 'h3'
import type { CrewDownloadAudit } from './types'

/** Records a crew download in `@frigear-nu/audit-log` (installed: `recordDownload` is its auto-imported util). */
export function crewRecordDownload(event: H3Event, audit: CrewDownloadAudit) {
  return recordDownload(event, { module: 'crew', ...audit })
}
