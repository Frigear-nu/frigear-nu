// Typed path builders of the activity HTTP API. App code, tests and docs use these instead of string literals.

export const activityApi = {
  /**
   * `GET` the caller's own activity, newest first (`activity:read`): `view` is `scopes` (their teams and operations, the
   * default), `mine` or `about`; `limit`, `before`.
   */
  me: '/api/activity/me',
  admin: {
    /** `GET` every shared entry, newest first, or with `user` one user's (`activity:admin`): `limit`, `before`. */
    list: '/api/admin/activity',
    /** `DELETE` one entry (`activity:admin`). */
    entry: (id: string) => `/api/admin/activity/${encodeURIComponent(id)}`,
    /** `POST` to run the retention prune now (`activity:admin`). */
    prune: '/api/admin/activity/prune',
  },
} as const
