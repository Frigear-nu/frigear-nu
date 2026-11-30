import type { PublicTeamSummaryDto } from '../../../../types'

// The public teams (public, with a slug), for anybody: no `authorize`, the answer is an allowlist (`PublicTeamSummaryDto`).
// `?section=projects` keeps the teams of one public section (an unknown section lists nothing).
export default defineEventHandler(async (event): Promise<PublicTeamSummaryDto[]> => {
  const query = await getValidatedQuery(event, teamPublicListQuery.parse)
  return listPublicTeams(event, query.section)
})
