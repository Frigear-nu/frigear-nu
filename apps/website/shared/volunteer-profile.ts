import { z } from 'zod'
import type { StatusBadgeItem } from '@frigear-nu/ui/types'

// Frigear's volunteer profile on a user: the people number (their id in the volunteer system) and their own photo and
// tagging choices. The columns live in `server/db/extend.sqlite.ts`; the rules here are shared by the routes, the
// `server/plugins/volunteer-profile.ts` hooks and the forms. The DTO fields are typed in `app/types/volunteer-profile.d.ts`.

/** The longest people number stored on a user. */
export const PEOPLE_NUMBER_MAX_LENGTH = 64

/** The media opt-outs the admin users list filters by (`?mediaOptOut=`). */
export const MEDIA_OPT_OUTS = ['photo', 'tag'] as const
export type MediaOptOut = typeof MEDIA_OPT_OUTS[number]

/** A people number as stored: trimmed, or `null` when empty. */
export const normalizePeopleNumber = (value: string | null | undefined): string | null => value?.trim() || null

/**
 * A people number in a request body: trimmed, at most 64 characters, on one line, or `null` to clear it. An empty
 * string clears it too. Not unique: two users may type the same number.
 */
export const peopleNumberField = () => z.string().trim().max(PEOPLE_NUMBER_MAX_LENGTH)
  .regex(/^[^\p{Cc}\p{Cf}]*$/u, { message: 'Enter the number on one line.' })
  .transform(value => value || null)
  .nullable()

/** The i18n keys of the volunteer profile's badges (website `i18n/locales`). */
export const MEDIA_BADGE_LABEL_KEYS = {
  noPhotos: 'volunteerProfile.media.noPhotos',
  noTagging: 'volunteerProfile.media.noTagging',
} as const

/** A user row (or ref) as the hooks hand it over: sqlite drivers may give the booleans as 0/1. */
export type MediaOptOutRow = { photoOptOut?: unknown, tagOptOut?: unknown, [column: string]: unknown }

/** The badges staff lists show next to a person who opted out of photos or of tagging. */
export function mediaBadges(row: MediaOptOutRow | null | undefined): StatusBadgeItem[] {
  const badges: StatusBadgeItem[] = []
  if (row?.photoOptOut) badges.push({ key: 'noPhotos', labelKey: MEDIA_BADGE_LABEL_KEYS.noPhotos, label: 'No photos', icon: 'i-lucide-camera-off', color: 'warning' })
  if (row?.tagOptOut) badges.push({ key: 'noTagging', labelKey: MEDIA_BADGE_LABEL_KEYS.noTagging, label: 'No tagging', icon: 'i-lucide-tag', color: 'warning' })
  return badges
}

const enc = (value: number | string) => encodeURIComponent(String(value))

/** The volunteer profile's routes. */
export const volunteerProfileApi = {
  /** `PATCH { peopleNumber?, photoOptOut?, tagOptOut? }`: the caller's own (`profile:write`); answers the profile DTO. */
  account: '/api/account/volunteer-profile',
  /** `PATCH { peopleNumber }`: a user's people number (`users:update`); answers the staff user DTO. */
  adminUser: (id: number | string) => `/api/admin/users/${enc(id)}/volunteer-profile`,
  /** `GET ?locale=`: the CSV of an operation's crew who opted out of photos or tagging (`crew:manage` + `crew:pii`). */
  mediaOptOuts: (operationId: string) => `/api/admin/crew/operations/${enc(operationId)}/media-opt-outs`,
}
