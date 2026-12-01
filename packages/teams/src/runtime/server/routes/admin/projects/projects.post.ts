import { created } from '@frigear-nu/module-kit/server'
import { teamsAccess } from '../../../../access'
import type { AdminProjectDto } from '../../../../../types'

// Creates a project for an owner: the platform (`ownerId: null`) or any owner `teams:owner:resolve` knows (400 when
// not). 409 for a URL name in use.
export default defineEventHandler(async (event): Promise<AdminProjectDto> => {
  await authorize(event, teamsAccess.permissions.manage)
  const input = await readValidatedBody(event, projectInput.parse)
  const row = await createProjectRow(event, input)
  return created(event, await toAdminProjectDtoOf(event, row))
})
