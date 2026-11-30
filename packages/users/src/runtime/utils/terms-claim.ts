// The `terms` claim: the latest terms acceptance of a user, handed to applications that sign in with OAuth (profile
// scope, like `locale` and `color_mode`). Only an application that tracks terms itself uses it, and only when its terms
// are the same (the same version and the exact same text, by its SHA-256): it records the acceptance, so the user is
// not asked to accept the same terms twice. Pure helpers, shared by both sides.

/** The `terms` claim. `accepted_at` is in epoch seconds, like `auth_time`. */
export type UsersTermsClaim = {
  version: string
  locale: string
  /** SHA-256 (hex) of the terms file the user accepted. */
  content_hash: string
  accepted_at: number
}

/** The claim of a history row (the user's latest acceptance). */
export function toUsersTermsClaim(row: { version: string, locale: string, contentHash: string, acceptedAt: number | Date }): UsersTermsClaim {
  const acceptedAt = row.acceptedAt instanceof Date ? row.acceptedAt.getTime() : row.acceptedAt
  return { version: row.version, locale: row.locale, content_hash: row.contentHash, accepted_at: Math.floor(acceptedAt / 1000) }
}

/**
 * The acceptance a `terms` claim proves here: when it is for this app's current version and its hash is the hash of one
 * of this app's terms files (the text is the same, byte for byte). The locale is the matching file's; `acceptedAt` in
 * epoch milliseconds. `null` for anything else (other terms, an older version, a malformed claim).
 */
export function matchUsersTermsClaim(
  value: unknown,
  config: { version: string, hashes: Record<string, string> },
  now = Date.now(),
): { locale: string, acceptedAt: number } | null {
  if (!value || typeof value !== 'object') return null
  const claim = value as Partial<Record<keyof UsersTermsClaim, unknown>>
  if (claim.version !== config.version || typeof claim.content_hash !== 'string') return null
  if (typeof claim.accepted_at !== 'number' || !Number.isFinite(claim.accepted_at) || claim.accepted_at <= 0) return null
  // Prefer the claimed locale when its file has that hash; else any file with the same text.
  const locales = Object.keys(config.hashes)
  const claimed = typeof claim.locale === 'string' && config.hashes[claim.locale] === claim.content_hash ? claim.locale : undefined
  const locale = claimed ?? locales.find(code => config.hashes[code] === claim.content_hash)
  if (!locale) return null
  // A time in the future is the issuer's clock, not an acceptance that has not happened: use now.
  return { locale, acceptedAt: Math.min(claim.accepted_at * 1000, now) }
}
