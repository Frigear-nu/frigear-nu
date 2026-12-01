import { idParams } from '@frigear-nu/module-kit/server'
import type { CampaignDto } from '../../../../../types'
import { campaignsAccess } from '../../../../access'

// `POST /api/admin/campaigns/:id/activate` (`campaigns:send` or the owner's permission; an important message
// `campaigns:send-important` too): arms a managed draft by its trigger. Relative to an owner date it is `scheduled`, or
// `held` when that time has passed or the owner is not live; on an owner happening it is `active`. 409 `trigger_manual`
// for a message sent by hand, 409 `not_draft`.
export default defineEventHandler(async (event): Promise<CampaignDto> => {
  await requireAuth(event)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const { row, principal } = await campaignsAuthorizeCampaign(event, id, campaignsAccess.permissions.send)
  if (row.important) await authorize(event, campaignsAccess.permissions['send-important'], row)
  return campaignsToDto(await campaignsActivate(event, row, principal.user ? Number(principal.user.id) : null))
})
