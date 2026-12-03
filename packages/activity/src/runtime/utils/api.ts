// Typed path builders of the activity HTTP API. App code, tests and docs use these instead of string literals.

export const activityApi = {
  /** `GET` what was done to the caller, newest first, worded for them (`activity:read`): `limit`, `before`. */
  me: '/api/activity/me',
  admin: {
    /** `GET` every entry, newest first, or with `user` one user's (`activity:admin`): `limit`, `before`. */
    list: '/api/admin/activity',
    /** `DELETE` one entry (`activity:admin`). */
    entry: (id: string) => `/api/admin/activity/${encodeURIComponent(id)}`,
    /** `POST` to run the retention prune now (`activity:admin`). */
    prune: '/api/admin/activity/prune',
  },
} as const
