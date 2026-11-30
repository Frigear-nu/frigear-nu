import type { PublicTeamSummaryDto } from '../../../../types'

// The public teams (public, with a slug), for anybody: no `authorize`, the answer is an allowlist (`PublicTeamSummaryDto`).
export default defineEventHandler(async (event): Promise<PublicTeamSummaryDto[]> => listPublicTeams(event))
