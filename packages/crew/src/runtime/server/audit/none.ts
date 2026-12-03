import type { H3Event } from 'h3'
import type { CrewDownloadAudit } from './types'

/** Without `@frigear-nu/audit-log` there is nowhere to record the download. */
export async function crewRecordDownload(_event: H3Event, _audit: CrewDownloadAudit): Promise<null> {
  return null
}
