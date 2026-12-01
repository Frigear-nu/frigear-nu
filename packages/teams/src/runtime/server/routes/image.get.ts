import { z } from 'zod'
import { notFound } from '@frigear-nu/module-kit/server'
import { TEAM_IMAGE_FILE_PATTERN } from '../../utils/slug'

const paramsSchema = z.object({
  teamId: z.string().regex(/^tem_[0-9a-z]{1,64}$/i),
  file: z.string().regex(TEAM_IMAGE_FILE_PATTERN),
})

// An uploaded team image, public like the team pages it is shown on: images are only uploaded for display. Only an
// image's own file name is looked up; anything else is a 404.
export default defineEventHandler(async (event) => {
  const params = await getValidatedRouterParams(event, value => paramsSchema.safeParse(value))
  if (!params.success) throw notFound('There is no image.')
  return serveTeamImage(event, params.data.teamId, params.data.file)
})
