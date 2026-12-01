import { created } from '@frigear-nu/module-kit/server'
import type { CampaignDto } from '../../../../../types'
import { campaignsAccess } from '../../../../access'
import { campaignOwnerCreateInput, campaignOwnerParams } from '../../../../utils/schemas'

// `POST /api/admin/campaigns/owners/:type/:id/campaigns` (the owner's permission): a draft message of the owner, to one of
// its audiences, sent by hand, relative to one of its dates or on one of its happenings. `important` needs
// `campaigns:send-important` too. 400 `validation_failed` for an audience, date, happening or `{{variable}}` the owner
// does not have.
export default defineEventHandler(async (event): Promise<CampaignDto> => {
  await requireAuth(event)
  const { type, id } = await getValidatedRouterParams(event, campaignOwnerParams.parse)
  const { definition, principal } = await campaignsAuthorizeOwner(event, type, id)
  const input = await readValidatedBody(event, campaignOwnerCreateInput.parse)
  if (input.important) await authorize(event, campaignsAccess.permissions['send-important'])
  const row = await campaignsCreateOwnerCampaign(event, definition, id, input, principal.user ? Number(principal.user.id) : null)
  return created(event, await campaignsToDto(row))
})
