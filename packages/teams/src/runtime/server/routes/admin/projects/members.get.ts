import { idParams } from '@frigear-nu/module-kit/server'
import { teamsAccess } from '../../../../access'
import type { ProjectMemberDto } from '../../../../../types'

// The project's leads and members, leads first. Emails only with `teams:pii`.
export default defineEventHandler(async (event): Promise<ProjectMemberDto[]> => {
  await authorize(event, teamsAccess.permissions.manage)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const project = await getProjectOr404(id)
  await authorize(event, teamsAccess.permissions.manage, project)
  return projectMembersOf(project.id, await allows(event, teamsAccess.permissions.pii))
})
