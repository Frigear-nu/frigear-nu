import { absoluteUserAvatarUrl } from '@frigear-nu/users/api'
import { translate } from '@frigear-nu/ui/translated'
import type { Translated } from '@frigear-nu/ui/translated'

// The photo opt-out export of an operation's crew (`media-opt-outs.get.ts`): rows to people, people to CSV. No database
// here, so it is testable on its own.

/** One person in the export: everyone taking part in the operation who opted out of photos or of tagging. */
export type MediaOptOutPerson = {
  userId: number
  name: string
  nickname: string | null
  email: string
  avatar: string | null
  photoOptOut: boolean
  tagOptOut: boolean
  /** The names of the person's teams in the operation, in the export's language. */
  teams: string[]
}

/** A row of the export's query: one per team membership, sorted by name, user id and team. */
export type MediaOptOutQueryRow = {
  userId: number
  name: string
  nickname: string | null
  email: string
  avatar: string | null
  photoOptOut: boolean | number | null
  tagOptOut: boolean | number | null
  teamName: Translated | null
}

/** The columns of the media opt-out export, in order. */
export const MEDIA_OPT_OUT_COLUMNS = ['name', 'nickname', 'email', 'avatar_url', 'photo_opt_out', 'tag_opt_out', 'team'] as const

/** One person per user (their teams joined, in `locale`), in the rows' order. */
export function mediaOptOutPeople(rows: MediaOptOutQueryRow[], locale = 'en'): MediaOptOutPerson[] {
  const byUser = new Map<number, MediaOptOutPerson>()
  for (const row of rows) {
    const team = translate(row.teamName, locale)
    const seen = byUser.get(row.userId)
    if (seen) {
      if (team && !seen.teams.includes(team)) seen.teams.push(team)
      continue
    }
    byUser.set(row.userId, {
      userId: row.userId,
      name: row.name,
      nickname: row.nickname ?? null,
      email: row.email,
      avatar: row.avatar ?? null,
      photoOptOut: !!row.photoOptOut,
      tagOptOut: !!row.tagOptOut,
      teams: team ? [team] : [],
    })
  }
  return [...byUser.values()]
}

// A cell a spreadsheet would run as a formula (`=`, `+`, `-`, `@`, tab, carriage return) gets a leading `'`.
const csvCell = (value: string | boolean | null): string => {
  const text = typeof value === 'boolean' ? String(value) : value ?? ''
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

/**
 * The opt-outs as CSV (a header row, then one row per person, CRLF line ends), with a BOM so spreadsheets read UTF-8.
 * `origin` is the app's public origin: an avatar uploaded to the app (a path on it) becomes an absolute URL there.
 */
export function mediaOptOutsCsv(people: MediaOptOutPerson[], options: { origin?: string } = {}): string {
  const lines = [
    MEDIA_OPT_OUT_COLUMNS.join(','),
    ...people.map(person => [person.name, person.nickname, person.email, absoluteUserAvatarUrl(person.avatar, options.origin), person.photoOptOut, person.tagOptOut, person.teams.join('; ')].map(csvCell).join(',')),
  ]
  return `\uFEFF${lines.join('\r\n')}\r\n`
}
