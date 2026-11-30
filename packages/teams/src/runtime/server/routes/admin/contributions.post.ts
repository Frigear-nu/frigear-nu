import { created, idParams } from '@frigear-nu/module-kit/server'
import { teamsAccess } from '../../../access'
import type { TeamContributionDto } from '../../../../types'

// Links a team that works on this one (a project, say), with an optional note. 400 for the team itself or an unknown
// team, 409 when it is linked already. Any team may be linked to any other.
export default defineEventHandler(async (event): Promise<TeamContributionDto> => {
  await authorize(event, teamsAccess.permissions.manage)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const input = await readValidatedBody(event, teamContributionInput.parse)
  const project = await getTeamOr404(id)
  await authorize(event, teamsAccess.permissions.manage, project)
  const row = await insertTeamContribution(project, input)
  return created(event, await teamContributionDtoOf(row))
})
