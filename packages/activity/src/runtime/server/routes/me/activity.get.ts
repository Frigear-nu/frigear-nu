import { activityAccess } from '../../../access'
import type { ActivityPageDto } from '../../../../types'

// What was done to the caller, repeats grouped, newest first, worded for them ("Approved your crew application")
// (`activity:read`, every signed-in user). Never who did it: members do not see which staff member acted on them.
// Nothing about anyone else: no action is shared with a group yet.
export default defineEventHandler(async (event): Promise<ActivityPageDto> => {
  const { user } = await authorize(event, activityAccess.permissions.read)
  const query = await getValidatedQuery(event, activityFeedQuery.parse)
  const userId = String(user.id)
  return activityPage({ kind: 'about', userId }, { limit: query.limit, before: parseActivityCursor(query.before), viewerId: userId, actors: false })
})
