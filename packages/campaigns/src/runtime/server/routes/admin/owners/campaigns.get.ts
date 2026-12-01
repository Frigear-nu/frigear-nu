import type { CampaignOwnerCampaignsDto } from '../../../../../types'
import { campaignOwnerParams } from '../../../../utils/schemas'

// `GET /api/admin/campaigns/owners/:type/:id/campaigns` (the owner's permission, such as `events:manage`): the owner
// (name, dates, whether it is live) and its messages, newest first, with their counts.
export default defineEventHandler(async (event): Promise<CampaignOwnerCampaignsDto> => {
  await requireAuth(event)
  const { type, id } = await getValidatedRouterParams(event, campaignOwnerParams.parse)
  const { definition, owner } = await campaignsAuthorizeOwner(event, type, id)
  return campaignsOwnerCampaigns(definition, id, owner)
})
