// Typed path builders of the activity HTTP API. App code, tests and docs use these instead of string literals.

export const activityApi = {
  /** `GET` the caller's own feed, newest first: the actions in their operations, teams and their own (`limit`, `before`). */
  me: '/api/activity/me',
  admin: {
    /** `GET` the whole feed, newest first (`activity:read`): `limit`, `before`. */
    list: '/api/admin/activity',
  },
} as const
