import { notFound } from '@frigear-nu/module-kit/server'
import type { PublicTeamDto } from '../../../../types'

// One public team by slug, for anybody: no `authorize`. A team that is not public, has no slug or does not exist is
// the same 404, and so is a malformed slug. The members are only those who chose to be listed.
export default defineEventHandler(async (event): Promise<PublicTeamDto> => {
  const params = await getValidatedRouterParams(event, value => teamPublicParams.safeParse(value))
  if (!params.success) throw notFound('Team not found.')
  return toPublicTeamDto(event, await getPublicTeamOr404(params.data.slug))
})
