// Typed path builders of the operations HTTP API. App code, tests and docs use these instead of string literals, so a
// changed URL is changed in one place. Every id and slug is URL-encoded.

const enc = encodeURIComponent

/** Public and self-service routes, under `/api/operations`. */
const PUBLIC_BASE = '/api/operations'
/** Staff routes, under `/api/admin/operations`. */
const ADMIN_BASE = '/api/admin/operations'

export const operationsApi = {
  /** `GET` the public operations and, when signed in, the ones the caller takes part in (`?status=` filters). */
  list: PUBLIC_BASE,
  /** `GET` one operation by its URL name: public ones for everyone, others for those who take part. */
  operation: (slug: string) => `${PUBLIC_BASE}/${enc(slug)}`,
  /** `GET` the venue layout of an operation (a plane layout of `@frigear-nu/maps`), for whoever may read it. */
  venueLayout: (slug: string) => `${PUBLIC_BASE}/${enc(slug)}/venue-layout`,
  /** `GET` the underlay image of the venue layout. */
  venueUnderlay: (slug: string) => `${PUBLIC_BASE}/${enc(slug)}/venue-layout/underlay`,
  me: {
    /** `GET` the operations the caller takes part in (`operations:participation:resolve`). */
    operations: `${PUBLIC_BASE}/me`,
    /**
     * `GET` the caller's active wristbands, with their operation (`operation-wristbands:me`, implicit) /
     * `POST { operationId, number, nfcUid }` registers the caller's own band, chip required (400 without it)
     * (`operation-wristbands:register`, implicit): 201 with the band; 403 `not_participating`, 409 `wristband_active_exists` / `wristband_taken`.
     */
    wristbands: `${PUBLIC_BASE}/me/wristbands`,
    /** `GET` the current operations the caller may register their own band for, each with the band they wear there. */
    wristbandRegister: `${PUBLIC_BASE}/me/wristbands/register`,
  },
  admin: {
    /** `GET` (paginated) / `POST` operations. */
    operations: ADMIN_BASE,
    /** `GET` / `PATCH` / `DELETE` one operation. */
    operation: (id: string) => `${ADMIN_BASE}/${enc(id)}`,
    /** `POST` `{ status }` to move an operation along its life cycle. */
    status: (id: string) => `${ADMIN_BASE}/${enc(id)}/status`,
    /** `GET` / `PUT` `{ layout }` the venue layout (a plane layout of `@frigear-nu/maps`). */
    venueLayout: (id: string) => `${ADMIN_BASE}/${enc(id)}/venue-layout`,
    /** `POST` (multipart `file`) the underlay image of the venue layout. */
    venueUnderlay: (id: string) => `${ADMIN_BASE}/${enc(id)}/venue-layout/underlay`,
    /** `PUT` `{ placement, revision? }` where the venue layout lies on the map and what is under it. */
    venuePlacement: (id: string) => `${ADMIN_BASE}/${enc(id)}/venue-layout/placement`,
    /**
     * `GET` the current operations staff hand out wristbands at (not wrapped up, archived or ended), soonest first:
     * the pairing station of the mobile app picks one. `operation-wristbands:pii`.
     */
    wristbandOperations: `${ADMIN_BASE}/wristband-operations`,
    /**
     * `GET` (paginated; `q` searches the person's name and email and finds a whole number or NFC UID;
     * `wristbandStatus`, `wristbandSource` and `userId` filter; sorts by `createdAt` or `status`) /
     * `POST { userId, number, nfcUid?, note?, replace?, force?, source? }` the wristbands of an operation (`source`:
     * `manual`, the default, or `station` for a band paired in the app; `force` takes the number and UID over from the
     * bands that have them, which are released and, when active, revoked).
     * `operation-wristbands:pii`, like every wristband route.
     */
    wristbands: (id: string) => `${ADMIN_BASE}/${enc(id)}/wristbands`,
    /** `PATCH { number?, nfcUid?, note? }` / `DELETE` (204) one wristband. */
    wristband: (id: string, wristbandId: string) => `${ADMIN_BASE}/${enc(id)}/wristbands/${enc(wristbandId)}`,
    /** `POST { status: 'lost' | 'revoked' }`: takes an active band out of use. */
    wristbandRevoke: (id: string, wristbandId: string) => `${ADMIN_BASE}/${enc(id)}/wristbands/${enc(wristbandId)}/revoke`,
    /** `POST { csv, dryRun }`: imports wristbands from a CSV (columns `email` | `userId` | an app's identity column, `number`, `nfcUid`). */
    wristbandImport: (id: string) => `${ADMIN_BASE}/${enc(id)}/wristbands/import`,
    /**
     * `POST { nfcUid }` or `POST { number }`: whose band a chip or a printed number is at the operation, `{ wristband }`
     * (any status, with the holder) or `{ wristband: null }`. The pairing station's "Tap a wristband". 400 for a
     * missing or malformed value.
     */
    wristbandLookup: (id: string) => `${ADMIN_BASE}/${enc(id)}/wristbands/lookup`,
    /** `GET ?q=`: people to give a wristband (the person picker), at most 20, with their emails. */
    wristbandPeople: (id: string) => `${ADMIN_BASE}/${enc(id)}/wristbands/people`,
    /** `GET` every wristband of one user, across operations (mounted below `/api/admin/users/:id`). */
    userWristbands: (userId: number | string) => `/api/admin/users/${enc(String(userId))}/wristbands`,
  },
} as const
