import { idParams } from '@frigear-nu/module-kit/server'
import type { CampaignDto } from '../../../../../types'
import { campaignsAccess } from '../../../../access'

// `GET /api/admin/campaigns/:id` (`campaigns:manage`; a managed campaign also with its owner's permission).
export default defineEventHandler(async (event): Promise<CampaignDto> => {
  await requireAuth(event)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const { row } = await campaignsAuthorizeCampaign(event, id, campaignsAccess.permissions.manage)
  return campaignsToDto(row)
})
