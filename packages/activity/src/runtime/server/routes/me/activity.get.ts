import type { ActivityPageDto } from '../../../../types'

// The caller's own feed: the actions recorded in their scopes (their own, their teams, the operations they take part
// in, from `activity:scopes:resolve`), repeats grouped, newest first. Every signed-in user, no permission.
export default defineEventHandler(async (event): Promise<ActivityPageDto> => {
  const { user } = await requireAuth(event)
  const query = await getValidatedQuery(event, activityFeedQuery.parse)
  const scopes = await activityScopesOf(event, user)
  return activityPage([...scopes], { limit: query.limit, before: parseActivityCursor(query.before) })
})
