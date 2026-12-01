import { idParams } from '@frigear-nu/module-kit/server'
import { teamsAccess } from '../../../../access'
import type { AdminProjectDto } from '../../../../../types'

export default defineEventHandler(async (event): Promise<AdminProjectDto> => {
  await authorize(event, teamsAccess.permissions.manage)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const row = await getProjectOr404(id)
  await authorize(event, teamsAccess.permissions.manage, row)
  return toAdminProjectDtoOf(event, row)
})
