import { idParams } from '@frigear-nu/module-kit/server'
import { teamsAccess } from '../../../access'
import type { TeamContributionsDto } from '../../../../types'

// The teams working on this team (a project, say), and the teams this one works on; public or not.
export default defineEventHandler(async (event): Promise<TeamContributionsDto> => {
  await authorize(event, teamsAccess.permissions.manage)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const team = await getTeamOr404(id)
  await authorize(event, teamsAccess.permissions.manage, team)
  return teamContributionsOf(team.id)
})
