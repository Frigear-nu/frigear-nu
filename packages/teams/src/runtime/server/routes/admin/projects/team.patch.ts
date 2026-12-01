import { teamsAccess } from '../../../../access'
import type { ProjectTeamDto } from '../../../../../types'

// Changes the note (what the team does on the project) and the order of a team on the project.
export default defineEventHandler(async (event): Promise<ProjectTeamDto> => {
  await authorize(event, teamsAccess.permissions.manage)
  const { id, linkId } = await getValidatedRouterParams(event, projectTeamParams.parse)
  const patch = await readValidatedBody(event, projectTeamPatchSchema.parse)
  const project = await getProjectOr404(id)
  await authorize(event, teamsAccess.permissions.manage, project)
  const existing = await getProjectTeamOr404(project.id, linkId)
  return projectTeamDtoOf(await patchProjectTeam(existing, patch))
})
