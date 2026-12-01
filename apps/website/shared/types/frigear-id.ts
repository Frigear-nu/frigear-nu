// The Frigear ID API (`server/api/account/id-code*`). Plain types without imports, so other apps (apps/mobile) can copy
// this file as it is.

/** `GET /api/account/id-code` (session or `frigear-id:read`): the caller's own code, valid for `expiresIn` seconds. */
export type FrigearIdCode = {
  /** The signed code (a JWT). */
  idCode: string
  /** What the QR code holds: `urn:frigear:id:<idCode>`. */
  payload: string
  expiresIn: number
}

/**
 * `POST /api/account/id-code/verify` with `{ code }` (`frigear-id:verify`): who the scanned code belongs to. The code
 * may also be a typed Frigear ID number (the user id) for wristband staff (`operation-wristbands:pii`); anyone else gets
 * 403 `scan_required`.
 */
export type FrigearIdVerification = {
  valid: true
  user: { id: string, name: string | null, avatar: string | null }
  /** Top global roles (those another of them inherits left out), highest first, without `user`. `label` is the configured (English) label. */
  roles: { key: string, label: string }[]
  membership: {
    /** Whether the person holds an entitled membership now (`active` or `trialing`, not ended). */
    active: boolean
    planKey: string | null
    planLabel: string | null
    /** The status of the entitled subscription, or of the latest one when none is entitled. */
    status: string | null
    /** ISO date: the end of the current period. */
    validUntil: string | null
  }
  /** Approved crew and team places in operations that are not over (not wrapped up or archived, not past their end). */
  crew: { operation: { id: string, name: string }, team: { id: string, name: string }, role: { key: string, label: string } }[]
  /** ISO date. */
  verifiedAt: string
}

/**
 * `POST /api/account/id-code/search` with `{ q }` (`frigear-id:verify` and `operation-wristbands:pii`, else 403
 * `scan_required`): the people a typed email (exact, any case) or name (at least 2 characters) may be, at most 10, by
 * name. Staff pick one and verify it by its number (`id`).
 */
export type FrigearIdMatch = {
  /** The Frigear ID number (the user id). */
  id: string
  name: string | null
  /** Absolute URL, or `null`. */
  avatar: string | null
  /** `a***@example.com`, or `null` without an email. */
  email: string | null
}
