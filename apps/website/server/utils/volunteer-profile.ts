import { eq, inArray } from 'drizzle-orm'
import type { AnyColumn, SQL } from 'drizzle-orm'
import type { StatusBadgeItem } from '@frigear-nu/ui/types'
import { MEDIA_OPT_OUTS, mediaBadges, normalizePeopleNumber } from '../../shared/volunteer-profile'
import type { MediaOptOut } from '../../shared/volunteer-profile'

// What `server/plugins/volunteer-profile.ts` does with the rows and queries the modules hand it: map rows the module
// already loaded into its DTOs, or build SQL the module folds into its own query. Nothing here runs a query. The
// columns come in as arguments (`schema.users`), so the rules are testable without a database.

/** The users columns of the volunteer profile (`server/db/extend.sqlite.ts`). */
export type VolunteerProfileColumns = { peopleNumber: AnyColumn, photoOptOut: AnyColumn, tagOptOut: AnyColumn }

/** A user row as the hooks receive it: every users column but the credentials. */
type VolunteerProfileRow = { peopleNumber?: unknown, photoOptOut?: unknown, tagOptOut?: unknown, [column: string]: unknown }

const peopleNumberOf = (row: VolunteerProfileRow): string | null =>
  typeof row.peopleNumber === 'string' ? normalizePeopleNumber(row.peopleNumber) : null

/**
 * The fields `users:dto` copies into one DTO: staff DTOs (`admin`) get the people number, the opt-outs and their
 * badges; the caller's own profile all three; refs (other modules' views of a person) only the opt-outs.
 */
export function volunteerProfileDtoFields(kind: 'admin' | 'profile' | 'ref', row: VolunteerProfileRow, badges?: StatusBadgeItem[]) {
  const optOuts = { photoOptOut: !!row.photoOptOut, tagOptOut: !!row.tagOptOut }
  if (kind === 'ref') return optOuts
  if (kind === 'profile') return { peopleNumber: peopleNumberOf(row), ...optOuts }
  return { peopleNumber: peopleNumberOf(row), ...optOuts, badges: [...(badges ?? []), ...mediaBadges(row)] }
}

/**
 * The admin users list's extra conditions (`users:admin:list`): `q` also matches a people number exactly (ORed with
 * the name and email match), `mediaOptOut=photo|tag` keeps the users who opted out of photos or of tagging.
 */
export function volunteerProfileListConditions(query: Record<string, unknown>, columns: VolunteerProfileColumns): { search: SQL[], filters: SQL[] } {
  const search: SQL[] = []
  const filters: SQL[] = []
  const peopleNumber = typeof query.q === 'string' ? normalizePeopleNumber(query.q) : null
  if (peopleNumber) search.push(eq(columns.peopleNumber, peopleNumber))
  const optOut = query.mediaOptOut
  if (typeof optOut === 'string' && (MEDIA_OPT_OUTS as readonly string[]).includes(optOut)) {
    filters.push(eq((optOut as MediaOptOut) === 'photo' ? columns.photoOptOut : columns.tagOptOut, true))
  }
  return { search, filters }
}

/**
 * The wristband import's `peopleNumber` column (`operations:wristbands:identities`): matched inside the import's one
 * users query; two people with the same number make the row ambiguous.
 */
export function volunteerProfileWristbandIdentity(columns: Pick<VolunteerProfileColumns, 'peopleNumber'>) {
  return {
    column: 'peopleNumber',
    aliases: ['peoplenumber', 'personnumber', 'people_number'],
    normalize: (value: string) => normalizePeopleNumber(value),
    where: (values: string[]) => inArray(columns.peopleNumber, values),
    key: (user: Record<string, unknown>) => peopleNumberOf(user),
  }
}

/** `crew:members`: the media badges of each member, from their user row (`users[i]` belongs to `members[i]`). */
export function addVolunteerProfileBadges(members: { badges: StatusBadgeItem[] }[], users: VolunteerProfileRow[]): void {
  members.forEach((member, index) => member.badges.push(...mediaBadges(users[index])))
}

/** `teams:public:members`: people who opted out of photos show no avatar on public pages. */
export function hidePhotoOptOutAvatars(members: { avatar?: string | null }[], users: VolunteerProfileRow[]): void {
  members.forEach((member, index) => {
    if (users[index]?.photoOptOut) member.avatar = null
  })
}
