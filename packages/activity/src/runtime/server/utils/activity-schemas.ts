import { z } from 'zod'

/** `GET /api/activity/me` and `GET /api/admin/activity`: how many lines (1-50, 20 by default) and where to start. */
export const activityFeedQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  /** The `next` of the page before. */
  before: z.string().trim().max(80).optional(),
})
