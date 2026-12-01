import { idParams, noContent } from '@frigear-nu/module-kit/server'
import { teamsAccess } from '../../../../access'

// Deletes a project with its leads, members and team links. The teams and their members stay. Its uploaded images are
// deleted too.
export default defineEventHandler(async (event) => {
  await authorize(event, teamsAccess.permissions.manage)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const existing = await getProjectOr404(id)
  await authorize(event, teamsAccess.permissions.manage, existing)
  await deleteProjectRow(existing.id)
  await deleteTeamImageFiles(existing.id)
  return noContent(event)
})
