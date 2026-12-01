import { idParams } from '@frigear-nu/module-kit/server'
import { teamsAccess } from '../../../../access'
import type { AdminProjectDto } from '../../../../../types'

// Edits the name, description, dates and public page fields. The owner is fixed.
export default defineEventHandler(async (event): Promise<AdminProjectDto> => {
  await authorize(event, teamsAccess.permissions.manage)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const patch = await readValidatedBody(event, projectPatchSchema.parse)
  const existing = await getProjectOr404(id)
  await authorize(event, teamsAccess.permissions.manage, existing)
  return toAdminProjectDtoOf(event, await patchProjectRow(existing, patch))
})
