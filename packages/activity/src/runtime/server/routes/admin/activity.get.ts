import { activityAccess } from '../../../access'
import type { ActivityPageDto } from '../../../../types'

// Staff's view of the feed (`activity:admin`), repeats grouped, newest first: every shared entry (the admin dashboard's
// "Recent activity"), or with `user` everything that user did or that was about them (their Activity tab).
export default defineEventHandler(async (event): Promise<ActivityPageDto> => {
  await authorize(event, activityAccess.permissions.admin)
  const query = await getValidatedQuery(event, activityAdminQuery.parse)
  const filter = query.user ? { kind: 'user' as const, userId: String(query.user) } : { kind: 'all' as const }
  return activityPage(filter, { limit: query.limit, before: parseActivityCursor(query.before) })
})
