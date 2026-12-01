import { created, idParams } from '@frigear-nu/module-kit/server'
import { teamsAccess } from '../../../../access'
import type { ProjectTeamDto } from '../../../../../types'

// Links a team that works on the project, with an optional note. 400 for an unknown team, 409 when it is linked already.
export default defineEventHandler(async (event): Promise<ProjectTeamDto> => {
  await authorize(event, teamsAccess.permissions.manage)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const input = await readValidatedBody(event, projectTeamInput.parse)
  const project = await getProjectOr404(id)
  await authorize(event, teamsAccess.permissions.manage, project)
  const row = await insertProjectTeam(project, input)
  return created(event, await projectTeamDtoOf(row))
})
