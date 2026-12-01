import type { H3Event } from 'h3'
import { apiError } from '@frigear-nu/module-kit/server'
import type { FrigearIdMatch } from '#shared/types/frigear-id'

/**
 * Who may find a person without their QR code, by their typed Frigear ID number, email or name: the staff who add a
 * wristband by hand (`@frigear-nu/operations`; coordinators and admins on this site). A typed value proves nothing about
 * who stands in front of you; the rotating QR code does.
 */
export const FRIGEAR_ID_LOOKUP_PERMISSION = 'operation-wristbands:pii'

/** A Frigear ID number as typed: the user id shown under the QR code ("Frigear ID 1"). */
export const isFrigearIdNumber = (code: string) => /^\d{1,15}$/.test(code)

/** The fewest characters a name search takes, and the most matches it answers. */
export const FRIGEAR_ID_SEARCH_MIN_LENGTH = 2
export const FRIGEAR_ID_SEARCH_LIMIT = 10

/** Throws 403 `scan_required` unless the caller may find people without their QR code. */
export async function assertFrigearIdLookup(event: H3Event) {
  if (!(await allows(event, FRIGEAR_ID_LOOKUP_PERMISSION))) {
    throw apiError(403, 'scan_required', 'Scan the person\'s QR code; only coordinators and admins can type a Frigear ID number, email or name.')
  }
}

/** `ada@example.com` → `a***@example.com`: enough to tell two people apart, not to learn the address. */
export function maskFrigearIdEmail(email: string | null): string | null {
  if (!email) return null
  const at = email.lastIndexOf('@')
  if (at < 1) return '***'
  return `${email[0]}***${email.slice(at)}`
}

/** Whether a typed search is an email address: then only an exact match (any case) counts. */
export const isFrigearIdEmailQuery = (q: string) => q.includes('@')

type SearchRef = { id: number, name: string | null, email: string | null, avatar: string | null }

/**
 * The matches of a search for `q` among `refs` (a `searchUserRefs` answer with emails): an email query keeps only the
 * exact address, any case; a name query keeps them all. At most {@link FRIGEAR_ID_SEARCH_LIMIT}, emails masked.
 * `avatar` turns a stored avatar into an absolute URL.
 */
export function toFrigearIdMatches(refs: SearchRef[], q: string, avatar: (value: string | null) => string | null = value => value): FrigearIdMatch[] {
  const term = q.trim().toLowerCase()
  const kept = isFrigearIdEmailQuery(term) ? refs.filter(ref => ref.email?.trim().toLowerCase() === term) : refs
  return kept.slice(0, FRIGEAR_ID_SEARCH_LIMIT).map(ref => ({
    id: String(ref.id),
    name: ref.name,
    avatar: avatar(ref.avatar),
    email: maskFrigearIdEmail(ref.email),
  }))
}
