import { idParams } from '@frigear-nu/module-kit/server'
import { teamsAccess } from '../../../../access'
import type { ProjectTeamDto } from '../../../../../types'

// The teams working on the project, public or not.
export default defineEventHandler(async (event): Promise<ProjectTeamDto[]> => {
  await authorize(event, teamsAccess.permissions.manage)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const project = await getProjectOr404(id)
  await authorize(event, teamsAccess.permissions.manage, project)
  return projectTeamsOf(project.id)
})
