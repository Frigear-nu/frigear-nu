import { idParams } from '@frigear-nu/module-kit/server'
import type { CampaignPreviewDto } from '../../../../../types'
import { campaignsAccess } from '../../../../access'

// `GET /api/admin/campaigns/:id/preview` (`campaigns:manage`; a managed campaign also with its owner's permission): how
// many recipients each channel would reach now (a scheduled message: the people resolved when it was scheduled; a managed
// one: who is in its audience now). 400 `audience_not_resolved` for a message whose audience lists nobody.
export default defineEventHandler(async (event): Promise<CampaignPreviewDto> => {
  await requireAuth(event)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const { row } = await campaignsAuthorizeCampaign(event, id, campaignsAccess.permissions.manage)
  return campaignsPreview(event, row)
})
