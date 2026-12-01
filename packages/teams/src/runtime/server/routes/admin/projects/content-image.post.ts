import { created, idParams } from '@frigear-nu/module-kit/server'
import { teamsAccess } from '../../../../access'
import { teamsApi } from '../../../../utils/api'
import type { ProjectContentImageDto } from '../../../../../types'

// Uploads an image for the project's page body (multipart `file`: a PNG, JPEG or WebP, 415 otherwise; at most
// `teams.maxImageBytes`, 413 above). Stored next to the project's image (`teams/<projectId>/content-<random>.<ext>`) and
// served publicly by `GET /api/projects/images/:projectId/:file`, like that image: the page embeds it by that URL, also
// in a preview before the project is public. Deleted with the project. Only registered with `teams.imageUpload`.
export default defineEventHandler(async (event) => {
  await authorize(event, teamsAccess.permissions.manage)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const existing = await getProjectOr404(id)
  await authorize(event, teamsAccess.permissions.manage, existing)
  const file = await storeTeamImage(event, existing.id, { name: 'content' })
  return created(event, { file, url: teamsApi.projectImage(existing.id, file) } satisfies ProjectContentImageDto)
})
