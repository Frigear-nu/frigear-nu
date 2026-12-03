// Typed path builders of the audit log HTTP API. App code, tests and docs use these instead of string literals, so a
// changed URL is changed in one place.

/** Staff routes, under `/api/admin/audit`. */
const ADMIN_BASE = '/api/admin/audit'

export const auditApi = {
  admin: {
    /**
     * `GET` one page of entries, newest first (`audit:pii`): `page`, `pageSize`, `q` (action or target id), `kind`,
     * `module`, `action`, `actorId`, `from` and `to` (ISO dates; a bare `to` date includes that day).
     */
    list: ADMIN_BASE,
    /** `GET` the modules that recorded entries, for the module filter (`audit:pii`). */
    modules: `${ADMIN_BASE}/modules`,
    /** `GET` every entry the same filters match, as CSV (`audit-export:pii`). The export is recorded itself. */
    export: `${ADMIN_BASE}/export`,
  },
} as const
