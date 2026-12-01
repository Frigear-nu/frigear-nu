import { idParams } from '@frigear-nu/module-kit/server'
import type { CampaignStatsDto } from '../../../../../types'
import { campaignsAccess } from '../../../../access'

// `GET /api/admin/campaigns/:id/stats` (`campaigns:manage`; a managed campaign also with its owner's permission): counts
// per channel (sent, skipped, failed, opened, clicked) and clicks per link. No recipient is named.
export default defineEventHandler(async (event): Promise<CampaignStatsDto> => {
  await requireAuth(event)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const { row } = await campaignsAuthorizeCampaign(event, id, campaignsAccess.permissions.manage)
  return campaignStats(row)
})
