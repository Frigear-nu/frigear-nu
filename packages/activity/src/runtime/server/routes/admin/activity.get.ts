import { activityAccess } from '../../../access'
import type { ActivityPageDto } from '../../../../types'

// The whole feed, every scope, repeats grouped, newest first: the admin dashboard's "Recent activity". `activity:read`;
// no record policy, so it is every entry.
export default defineEventHandler(async (event): Promise<ActivityPageDto> => {
  await authorize(event, activityAccess.permissions.read)
  const query = await getValidatedQuery(event, activityFeedQuery.parse)
  return activityPage(null, { limit: query.limit, before: parseActivityCursor(query.before) })
})
