import type { H3Event } from 'h3'
import type { SQL } from 'drizzle-orm'

import type { Translated } from '@frigear-nu/ui/translated'
import type { Schedule } from '@frigear-nu/module-kit/schedule'
import type { GeoPoint, MapLocation, PlaneFeature, PlaneFeatureCollection, PlanePlacement, PlaneUnderlay } from '@frigear-nu/maps/utils'

export type { Translated, Schedule, GeoPoint, MapLocation, PlaneFeature, PlaneFeatureCollection, PlanePlacement, PlaneUnderlay }

/** `planning -> active -> wrapped_up -> archived`, and `planning -> archived`. See `canTransition`. */
export type OperationStatus = 'planning' | 'active' | 'wrapped_up' | 'archived'

/**
 * Where an operation takes place: a name and an address to show, and the value of the location picker of
 * `@frigear-nu/maps` (`point`, with `radiusMeters` or an `area`). Any of them may be left out, not all.
 */
export type OperationLocation = Partial<MapLocation> & {
  name?: Translated
  address?: string
}

/** The image under a venue layout, as stored: the blob pathname never leaves the server. */
export type OperationVenueUnderlay = {
  pathname: string
  contentType: string
  width: number
  height: number
}

/** The venue layout as stored in `operations.venueLayout`: a plane layout whose underlay is a stored image. */
export type OperationVenueLayout = Omit<PlaneFeatureCollection, 'underlay'> & {
  underlay?: OperationVenueUnderlay | null
}

/**
 * The venue layout for the staff editor (`GET`/`PUT` of `operationsApi.admin.venueLayout`): the plane layout plus its
 * `revision`. Send the revision back with a change (`PUT { layout, revision }`, `POST underlay?revision=`) to get 409
 * `venue_layout_changed` instead of overwriting a change someone made since.
 */
export type OperationVenueLayoutDto = PlaneFeatureCollection & {
  revision: string
  /** The layout's placement on the map (saved apart: `PUT operationsApi.admin.venuePlacement`). */
  placement: PlanePlacement | null
  /** The placement's revision, sent back with `PUT .../placement` (409 `venue_placement_changed` when it moved since). */
  placementRevision: string
}

/** The venue layout as anyone who may read the operation sees it (`GET operationsApi.venueLayout`): with its placement. */
export type OperationPublicVenueLayoutDto = PlaneFeatureCollection & { placement: PlanePlacement | null }

/** The placement as stored in `operations.venuePlacement`. */
export type OperationVenuePlacement = PlanePlacement

/** What `PUT .../venue-layout/placement` answers: the saved placement and its new `revision`. */
export type OperationVenuePlacementDto = { placement: PlanePlacement | null, revision: string }

/** What an underlay upload answers: where the image is, and the layout's new `revision`. */
export type OperationVenueUnderlayDto = PlaneUnderlay & { revision: string }

export type ModuleOptions = {
  settings?: {
    pages?: {
      /** The public page of a public operation; must contain a `:slug` param. On by default (`/operations/:slug`), `false` turns it off. */
      public?: string | boolean
      /** Staff operation list (needs the `operations:manage` permission). `true` = `/admin/operations`. Off by default. */
      admin?: string | boolean
      /** Staff operation page (details and the tabs other modules add); must contain an `:id` param. `true` = `/admin/operations/:id`. Off by default. */
      adminOperation?: string | boolean
    }
  }
}

export type PublicModuleOptions = {
  pages: { public?: string, admin?: string, adminOperation?: string }
  /** `@frigear-nu/events` is installed: the forms offer the `eventId` field. */
  events: boolean
}

/** What anybody who may read an operation sees (`GET /api/operations`, `/me` and `/:slug`). */
export type OperationDto = {
  id: string
  slug: string
  name: Translated
  description: Translated | null
  hostName: string | null
  hostUrl: string | null
  startsAt: string
  endsAt: string | null
  schedule: Schedule | null
  location: OperationLocation | null
  status: OperationStatus
  public: boolean
  /** The `@frigear-nu/events` event this operation belongs to, when there is one. */
  eventId: string | null
}

/** The staff view (`/api/admin/operations`): the same fields plus the audit dates. */
export type AdminOperationDto = OperationDto & {
  createdAt: string
  updatedAt: string
}

/** Context of `operations:created`. */
export type OperationCreatedContext = {
  event: H3Event
  operation: AdminOperationDto
}

/** Context of `operations:updated`: the fields were edited. A status move fires `operations:status-changed` only. */
export type OperationUpdatedContext = {
  event: H3Event
  operation: AdminOperationDto
  previous: AdminOperationDto
}

/** Context of `operations:status-changed`. */
export type OperationStatusChangedContext = {
  event: H3Event
  operation: AdminOperationDto
  from: OperationStatus
  to: OperationStatus
}

/**
 * Context of `operations:participation:resolve`: listeners add the ids of the operations `user` takes part in. Crew
 * answers it with the operations whose teams the user is an active member of. Identify the user from `ctx.user`, never
 * from the session on `ctx.event`: it is empty for bearer requests, and `event` is `undefined` outside a request.
 */
export type OperationsParticipationContext = {
  event: H3Event | undefined
  user: { id: string | number }
  operationIds: Set<string>
}

/**
 * Context of `operations:participants:resolve`: listeners add the ids (as text) of the users who take part in any of
 * `operationIds`. Keep every query under D1's 100 bound parameters (`chunkParams` of `@frigear-nu/module-kit/server`).
 */
export type OperationsParticipantsContext = {
  event: H3Event | undefined
  operationIds: string[]
  userIds: Set<string>
}

/** The `operation` grant of `@frigear-nu/auth`: the users who take part in the operation. */
export type OperationGrant = { kind: 'operation', operationId: string }

/** A wristband's state: `active` (worn), `lost` (reported lost or replaced by a new band) or `revoked` (taken back). */
export type OperationWristbandStatus = 'active' | 'lost' | 'revoked'

/**
 * Why a band left use: `lost` / `revoked` (staff marked it so), `replaced` (the person got a new band) or `taken_over`
 * (another band took its number or chip).
 */
export type OperationWristbandRevokedReason = 'lost' | 'revoked' | 'replaced' | 'taken_over'

/**
 * How a wristband was added: by staff by hand (`manual`), by a CSV import, by the person themselves (`self`), or by
 * staff at a pairing station who scanned the person's Frigear ID and tapped the band (`station`).
 */
export type OperationWristbandSource = 'manual' | 'import' | 'self' | 'station'

/** The person wearing a band, as staff see it (`operation-wristbands:pii`). */
export type OperationWristbandPerson = {
  id: number
  name: string | null
  nickname: string | null
  email: string | null
  avatar: string | null
}

/** One wristband for staff (`/api/admin/operations/:id/wristbands`). Dates are ISO strings. */
export type OperationWristbandDto = {
  id: string
  operationId: string
  userId: number
  /** The person, `null` when the user no longer exists. */
  user: OperationWristbandPerson | null
  /** The printed (barcode) number. */
  number: string
  /** The NFC chip's UID: uppercase hex without separators, or `null`. */
  nfcUid: string | null
  status: OperationWristbandStatus
  note: string | null
  source: OperationWristbandSource
  createdAt: string
  createdBy: number | null
  revokedAt: string | null
  /** The user who marked it lost, revoked it or released it; `null` while active and for older bands. */
  revokedBy: number | null
  /** That user (`null` when unknown or the user no longer exists): "Revoked by <name>". */
  revokedByUser: OperationWristbandPerson | null
  revokedReason: OperationWristbandRevokedReason | null
  updatedAt: string
}

/**
 * Whose band a chip is at an operation (`POST /api/admin/operations/:id/wristbands/lookup` with `{ nfcUid }`): the band
 * with its holder, any status, or `null` when no band of the operation has the chip.
 */
export type OperationWristbandLookupDto = {
  wristband: OperationWristbandDto | null
}

/** One band of a person across operations (`GET /api/admin/users/:id/wristbands`): the band plus its operation. */
export type UserOperationWristbandDto = OperationWristbandDto & {
  operation: { id: string, slug: string, name: Translated } | null
}

/** The caller's own active band at one operation (`GET /api/operations/me/wristbands`). */
export type MyOperationWristbandDto = {
  id: string
  number: string
  /** The last 4 characters of the chip's UID, to tell bands apart; the whole UID is not shown. */
  nfcUidLast4: string | null
  status: OperationWristbandStatus
  operation: { id: string, slug: string, name: Translated, startsAt: string, endsAt: string | null, public: boolean }
}

/**
 * One operation the caller may register their own wristband for (`GET /api/operations/me/wristbands/register`): a
 * current operation they take part in (not wrapped up or archived, and not ended), with the band they wear there.
 */
export type OperationWristbandRegisterOption = {
  operation: { id: string, slug: string, name: Translated, status: OperationStatus, startsAt: string, endsAt: string | null }
  /** The caller's active band at the operation, `null` without one: only its last 4 characters. */
  myWristband: { id: string, numberLast4: string, nfcUidLast4: string | null } | null
}

/**
 * A current operation staff hand out wristbands at (`GET /api/admin/operations/wristband-operations`): the station
 * pairing of the mobile app picks one of these.
 */
export type OperationWristbandOperationDto = OperationWristbandRegisterOption['operation']

/**
 * What one CSV row of a wristband import does: `create` (a first band for the person), `replace` (the person's active
 * band becomes `lost` and this one is added), `unchanged` (the person wears this band already), `unmatched` (no user
 * found), `ambiguous` (more than one user has the value of an app's identity column), `conflict` (the number or UID is someone else's, the
 * file names it twice, or the person's band has another UID) or `invalid` (a value is missing or malformed).
 */
export type OperationWristbandImportAction = 'create' | 'replace' | 'unchanged' | 'unmatched' | 'ambiguous' | 'conflict' | 'invalid'

/** One row of a wristband import's answer. `line` is the line in the file (the header is line 1). */
export type OperationWristbandImportRow = {
  line: number
  action: OperationWristbandImportAction
  /**
   * Why a row is not applied: `number_taken`, `nfc_taken`, `duplicate_in_file`, `nfc_differs`, `number_missing`,
   * `number_too_long`, `nfc_invalid`, `identity_missing`, `user_id_invalid`, `user_not_found`, `identity_shared`;
   * `null` otherwise.
   */
  reason: string | null
  userId: number | null
  name: string | null
  email: string | null
  number: string
  nfcUid: string | null
  /**
   * The row's other columns, by their folded header name (lowercase letters and digits), with an app's identity
   * columns (`operations:wristbands:identities`) under their `column` and normalized: `{ peopleNumber: 'P-1' }`.
   */
  extra: Record<string, string>
}

/**
 * A column an app adds to the wristband CSV import to find people by (`operations:wristbands:identities`), such as an
 * id in an external system that the app keeps on `users`. Rows without a user id or email are matched through the
 * identities in the order they were pushed; more than one user with a row's value makes the row `ambiguous`
 * (`identity_shared`).
 */
export interface OperationWristbandIdentity {
  /** The key of the value in the import row's `extra`, e.g. `peopleNumber`. */
  column: string
  /** The header names that mean it, folded (lowercase letters and digits): `['peoplenumber', 'personnumber']`. */
  aliases: string[]
  /** The value as stored, or `null` when it is not one (the row then has no value for it). Default: trimmed. */
  normalize?: (value: string) => string | null
  /** The condition on `users` matching any of `values` (normalized): ORed into the import's one users query. */
  where: (values: string[]) => SQL
  /** The value of a loaded user row (every `users` column but the credentials), compared with the normalized ones. */
  key: (user: Record<string, unknown>) => string | null | undefined
}

/**
 * Context of `operations:wristbands:identities`: called once per import (the check and the commit), before any query.
 * Push the app's identity columns into `identities`; never query here.
 */
export type OperationWristbandsIdentitiesContext = {
  event: H3Event | undefined
  operationId: string
  identities: OperationWristbandIdentity[]
}

/** What `POST /api/admin/operations/:id/wristbands/import` answers. `applied` is 0 on a dry run. */
export type OperationWristbandImportResult = {
  dryRun: boolean
  rows: OperationWristbandImportRow[]
  counts: Record<OperationWristbandImportAction, number>
  applied: number
}
