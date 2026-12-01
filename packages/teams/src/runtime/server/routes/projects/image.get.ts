import { notFound } from '@frigear-nu/module-kit/server'

// An uploaded project image, public like the project pages it is shown on. Only an image's own file name is looked up;
// anything else is a 404.
export default defineEventHandler(async (event) => {
  const params = await getValidatedRouterParams(event, value => projectImageParams.safeParse(value))
  if (!params.success) throw notFound('There is no image.')
  return serveTeamImage(event, params.data.projectId, params.data.file)
})
