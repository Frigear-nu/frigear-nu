import { created, idParams } from '@frigear-nu/module-kit/server'
import { teamsAccess } from '../../../../access'
import type { ProjectMemberDto } from '../../../../../types'

// Adds a project lead or member. 400 for an unknown user, 409 when the user is on the project already. A project role
// grants no rights: managing the project stays with `teams:manage`.
export default defineEventHandler(async (event): Promise<ProjectMemberDto> => {
  const principal = await authorize(event, teamsAccess.permissions.manage)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const input = await readValidatedBody(event, projectMemberInput.parse)
  const project = await getProjectOr404(id)
  await authorize(event, teamsAccess.permissions.manage, project)
  await assertTeamsUserExists(input.userId)
  const row = await insertProjectMemberRow({ projectId: project.id, userId: input.userId, role: input.role, addedBy: Number(principal.user.id) })
  return created(event, await projectMemberDtoOf(row, await allows(event, teamsAccess.permissions.pii)))
})
