import { notFound } from '@frigear-nu/module-kit/server'
import type { PublicProjectDto } from '../../../../types'

// One public project by slug, for anybody: no `authorize`. A project that is not public, has no slug or does not exist
// is the same 404, and so is a malformed slug. Leads and members only when they chose to be listed; public teams only.
export default defineEventHandler(async (event): Promise<PublicProjectDto> => {
  const params = await getValidatedRouterParams(event, value => teamPublicParams.safeParse(value))
  if (!params.success) throw notFound('Project not found.')
  return toPublicProjectDto(event, await getPublicProjectOr404(params.data.slug))
})
