import { idParams } from '@frigear-nu/module-kit/server'
import type { CampaignDto } from '../../../../../types'
import { campaignsAccess } from '../../../../access'
import { campaignScheduleInput } from '../../../../utils/schemas'

// `POST /api/admin/campaigns/:id/schedule` (`campaigns:send`, a managed campaign also with its owner's permission; an
// important message `campaigns:send-important` too): `{ scheduledAt }` in the future. The audience of a message is
// resolved now (a managed one's when it starts); the lists of a campaign to lists are read when it goes out. Cancel it to
// stop it.
export default defineEventHandler(async (event): Promise<CampaignDto> => {
  await requireAuth(event)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const { scheduledAt } = await readValidatedBody(event, campaignScheduleInput.parse)
  const { row, principal } = await campaignsAuthorizeCampaign(event, id, campaignsAccess.permissions.send)
  if (row.important) await authorize(event, campaignsAccess.permissions['send-important'], row)
  campaignsRequireDraft(row)
  return campaignsToDto(await campaignsScheduleSend(event, row, principal.user ? Number(principal.user.id) : null, scheduledAt))
})
