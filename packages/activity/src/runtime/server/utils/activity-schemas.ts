import { z } from 'zod'

/** How many lines (1-50, 20 by default) and where to start: what every read of the feed takes. */
export const activityFeedQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  /** The `next` of the page before. */
  before: z.string().trim().max(80).optional(),
})

/** `GET /api/admin/activity`: every entry, or with `user` everything that user did or that was about them. */
export const activityAdminQuery = activityFeedQuery.extend({
  user: z.coerce.number().int().positive().optional(),
})
