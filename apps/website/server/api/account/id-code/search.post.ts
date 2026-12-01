import { z } from 'zod'
import {
  FRIGEAR_ID_SEARCH_LIMIT,
  FRIGEAR_ID_SEARCH_MIN_LENGTH,
  assertFrigearIdLookup,
  isFrigearIdEmailQuery,
  toFrigearIdMatches,
} from '../../../utils/frigear-id-lookup'
import type { FrigearIdMatch } from '#shared/types/frigear-id'

const searchBody = z.object({ q: z.string().trim().min(FRIGEAR_ID_SEARCH_MIN_LENGTH).max(200) })

// `POST /api/account/id-code/search` with `{ q }` (`frigear-id:verify`, plus `operation-wristbands:pii`, else 403
// `scan_required`): the people a typed email or name may be, for staff who cannot scan the person's QR code. An email is
// an exact match (any case), a name matches part of the name (`searchUserRefs`), at most 10, emails masked. It searches
// every user, not only the people taking part in an operation: a guest gets a wristband too. POST keeps the typed
// name or address out of URLs and logs. Staff pick a match and verify it by its number (`/api/account/id-code/verify`).
export default defineEventHandler(async (event): Promise<FrigearIdMatch[]> => {
  await authorize(event, 'frigear-id:verify')
  await assertFrigearIdLookup(event)
  const { q } = await readValidatedBody(event, searchBody.parse)
  // An address is matched exactly afterwards: fetch enough that longer addresses containing it cannot crowd it out.
  const refs = await searchUserRefs(q, { pii: true, limit: isFrigearIdEmailQuery(q) ? 100 : FRIGEAR_ID_SEARCH_LIMIT })
  return toFrigearIdMatches(refs, q, value => usersAvatarAbsoluteUrl(event, value))
})
