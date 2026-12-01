import { idParams } from '@frigear-nu/module-kit/server'
import { teamsAccess } from '../../../access'
import type { ProjectTeamDto } from '../../../../types'

// The projects a team works on, public or not. Read-only: the links are managed on the project.
export default defineEventHandler(async (event): Promise<ProjectTeamDto[]> => {
  await authorize(event, teamsAccess.permissions.manage)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const team = await getTeamOr404(id)
  await authorize(event, teamsAccess.permissions.manage, team)
  return teamProjectsOf(team.id)
})
