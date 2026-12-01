import type { CampaignDto } from '../../../../../types'
import { campaignsAccess } from '../../../../access'
import { campaignOwnerCampaignParams, campaignOwnerPatchInput } from '../../../../utils/schemas'

// `PATCH /api/admin/campaigns/owners/:type/:id/campaigns/:campaignId` (the owner's permission): changes a draft message
// of the owner; 409 `not_draft` once it is armed, scheduled or sent. Making it important, or changing an important one,
// needs `campaigns:send-important`.
export default defineEventHandler(async (event): Promise<CampaignDto> => {
  await requireAuth(event)
  const { type, id, campaignId } = await getValidatedRouterParams(event, campaignOwnerCampaignParams.parse)
  const { definition } = await campaignsAuthorizeOwner(event, type, id)
  const patch = await readValidatedBody(event, campaignOwnerPatchInput.parse)
  const row = await campaignsOwnerCampaignOr404(type, id, campaignId)
  if (patch.important || row.important) await authorize(event, campaignsAccess.permissions['send-important'], row)
  return campaignsToDto(await campaignsUpdateOwnerCampaign(event, definition, row, patch))
})
