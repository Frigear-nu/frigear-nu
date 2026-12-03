import { z } from 'zod'

/** How many lines (1-50, 20 by default) and where to start: what every read of the feed takes. */
export const activityFeedQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  /** The `next` of the page before. */
  before: z.string().trim().max(80).optional(),
})

/**
 * `GET /api/activity/me`: `scopes` (the default) is what happened in the caller's teams and operations, `mine` what they
 * did, `about` what was done to them.
 */
export const activityMeQuery = activityFeedQuery.extend({
  view: z.enum(['scopes', 'mine', 'about']).default('scopes'),
})

/** `GET /api/admin/activity`: every shared entry, or with `user` everything that user did or that was about them. */
export const activityAdminQuery = activityFeedQuery.extend({
  user: z.coerce.number().int().positive().optional(),
})
