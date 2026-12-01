import { noContent } from '@frigear-nu/module-kit/server'
import { campaignOwnerCampaignParams } from '../../../../utils/schemas'

// `DELETE /api/admin/campaigns/owners/:type/:id/campaigns/:campaignId` (the owner's permission): deletes a draft message
// of the owner; 409 `not_draft` for one that is armed, scheduled or went out (cancel it instead).
export default defineEventHandler(async (event) => {
  await requireAuth(event)
  const { type, id, campaignId } = await getValidatedRouterParams(event, campaignOwnerCampaignParams.parse)
  await campaignsAuthorizeOwner(event, type, id)
  const row = await campaignsOwnerCampaignOr404(type, id, campaignId)
  campaignsRequireDraft(row)
  await deleteCampaign(row)
  return noContent(event)
})
