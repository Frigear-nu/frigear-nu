import { activityAccess } from '../../../access'
import type { ActivityPageDto } from '../../../../types'
import type { ActivityFilter } from '../../utils/activity'

// The caller's own activity, repeats grouped, newest first (`activity:read`, every signed-in user):
// - `view=scopes` (the default): what happened in their teams and operations (`activity:scopes:resolve`) and to them.
// - `view=mine`: what they did. `view=about`: what was done to them.
export default defineEventHandler(async (event): Promise<ActivityPageDto> => {
  const { user } = await authorize(event, activityAccess.permissions.read)
  const query = await getValidatedQuery(event, activityMeQuery.parse)
  const userId = String(user.id)
  const filter: ActivityFilter = query.view === 'mine'
    ? { kind: 'actor', userId }
    : query.view === 'about'
      ? { kind: 'about', userId }
      : { kind: 'scopes', scopes: [...await activityScopesOf(event, user)] }
  return activityPage(filter, { limit: query.limit, before: parseActivityCursor(query.before), viewerId: userId })
})
