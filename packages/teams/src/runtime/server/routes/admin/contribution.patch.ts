import { teamsAccess } from '../../../access'
import type { TeamContributionDto } from '../../../../types'

// Changes the note (what the team does there) and the order of a team working on this one.
export default defineEventHandler(async (event): Promise<TeamContributionDto> => {
  await authorize(event, teamsAccess.permissions.manage)
  const { id, contributionId } = await getValidatedRouterParams(event, teamContributionParams.parse)
  const patch = await readValidatedBody(event, teamContributionPatchSchema.parse)
  const project = await getTeamOr404(id)
  await authorize(event, teamsAccess.permissions.manage, project)
  const existing = await getTeamContributionOr404(project.id, contributionId)
  return teamContributionDtoOf(await patchTeamContribution(existing, patch))
})
