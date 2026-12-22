import type { H3Event } from 'h3'
import { helpCenterAccess } from '../../access'
import type { HelpChecklistDto } from '../../../types'

/** The body of `GET /api/help-center/me/checklists` and the preloads' `help-center:widget:checklists`, so both always return the same thing. */
export default async function myChecklists(event: H3Event): Promise<HelpChecklistDto[]> {
  await authorize(event, helpCenterAccess.permissions.read)
  return loadViewerChecklists(await helpCenterRequest(event))
}
