import { idParams } from '@frigear-nu/module-kit/server'
import type { CampaignDto } from '../../../../../types'
import { campaignsAccess } from '../../../../access'

// `POST /api/admin/campaigns/:id/send` (`campaigns:send`, a managed campaign also with its owner's permission; an
// important message `campaigns:send-important` too): sends a draft, or a held managed message, now. The deliver task
// sends it in batches; one batch starts right after the answer. 400 `validation_failed` when it is not ready, 400
// `audience_not_resolved` when it would reach nobody, 409 `not_draft`, 409 `trigger_not_manual` for a managed draft that
// goes out on its own (arm it).
export default defineEventHandler(async (event): Promise<CampaignDto> => {
  await requireAuth(event)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const { row, principal } = await campaignsAuthorizeCampaign(event, id, campaignsAccess.permissions.send)
  if (row.important) await authorize(event, campaignsAccess.permissions['send-important'], row)
  if (row.status !== 'held') campaignsRequireDraft(row)
  const updated = await campaignsScheduleSend(event, row, principal.user ? Number(principal.user.id) : null)
  campaignsDeliverSoon(event)
  return campaignsToDto(updated)
})
