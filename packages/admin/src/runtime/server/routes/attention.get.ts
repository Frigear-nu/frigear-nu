import { checks } from '#admin-attention'
import { collectAdminAttention } from '../attention'
import type { AdminAttentionDto } from '../../../types'

// The "Needs attention" card of the admin dashboard: every check the caller holds the permission of, counted side by
// side. Any signed-in caller (no record, no list of other people: only counts); the checks each name their permission,
// and their handlers check what more they need.
export default defineEventHandler(async (event): Promise<AdminAttentionDto> => {
  await requireAuth(event)
  return { items: await collectAdminAttention(event, checks, permission => allows(event, permission as Parameters<typeof allows>[1])) }
})
