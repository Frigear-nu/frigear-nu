import { idParams } from '@frigear-nu/module-kit/server'
import type { CampaignDto } from '../../../../../types'
import { campaignsAccess } from '../../../../access'

// `POST /api/admin/campaigns/:id/cancel` (`campaigns:send`; a managed campaign also with its owner's permission): stops
// a scheduled, held or armed campaign or one being sent; what is not sent yet is skipped. 409 `not_cancellable` otherwise.
export default defineEventHandler(async (event): Promise<CampaignDto> => {
  await requireAuth(event)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const { row } = await campaignsAuthorizeCampaign(event, id, campaignsAccess.permissions.send)
  return campaignsToDto(await campaignsCancel(row))
})
