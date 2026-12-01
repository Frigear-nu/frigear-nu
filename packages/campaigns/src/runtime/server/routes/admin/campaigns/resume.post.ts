import { idParams } from '@frigear-nu/module-kit/server'
import type { CampaignDto } from '../../../../../types'
import { campaignsAccess } from '../../../../access'

// `POST /api/admin/campaigns/:id/resume` (`campaigns:send` or the owner's permission; an important message
// `campaigns:send-important` too): arms a paused message again. 409 `not_paused` otherwise.
export default defineEventHandler(async (event): Promise<CampaignDto> => {
  await requireAuth(event)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const { row } = await campaignsAuthorizeCampaign(event, id, campaignsAccess.permissions.send)
  if (row.important) await authorize(event, campaignsAccess.permissions['send-important'], row)
  return campaignsToDto(await campaignsResume(row))
})
