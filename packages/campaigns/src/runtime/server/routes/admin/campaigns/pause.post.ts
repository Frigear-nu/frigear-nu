import { idParams } from '@frigear-nu/module-kit/server'
import type { CampaignDto } from '../../../../../types'
import { campaignsAccess } from '../../../../access'

// `POST /api/admin/campaigns/:id/pause` (`campaigns:send` or the owner's permission): an armed message stops reacting to
// its owner's happenings until it is resumed; what is queued stays queued. 409 `not_active` otherwise.
export default defineEventHandler(async (event): Promise<CampaignDto> => {
  await requireAuth(event)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const { row } = await campaignsAuthorizeCampaign(event, id, campaignsAccess.permissions.send)
  return campaignsToDto(await campaignsPause(row))
})
