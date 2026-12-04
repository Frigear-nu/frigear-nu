import { apiError } from '@frigear-nu/module-kit/server'
import type { AccessDto } from '../../../utils/permissions'
import { getAccess, RoleResolutionError } from '../../utils/access'
import { requireAuth } from '../../utils/auth'

// `GET /api/auth/me/access`: what the caller may do (any credential). 401 when nobody is signed in. The client's
// `useAuthorization()` reads it; `permissions` is every registered permission a check without a record allows.
export default defineEventHandler(async (event): Promise<AccessDto> => {
  await requireAuth(event)
  setResponseHeader(event, 'cache-control', 'private, no-store')
  try {
    return (await getAccess(event))!
  }
  catch (error) {
    if (error instanceof RoleResolutionError) throw apiError(503, 'access_unavailable', 'Access could not be checked. Try again.')
    throw error
  }
})
