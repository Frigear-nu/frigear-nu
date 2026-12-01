import { db, schema } from '@nuxthub/db'
import { and, asc, eq, or } from 'drizzle-orm'
import { absoluteUserAvatarUrl } from '@frigear-nu/users/api'
import { translate } from '../../utils'
import type { CrewMediaOptOutRow } from '../../../types'
import { crewTakesPart } from './crew'

/** The columns of the media opt-out export, in order. */
export const CREW_MEDIA_OPT_OUT_COLUMNS = ['name', 'nickname', 'email', 'avatar_url', 'photo_opt_out', 'tag_opt_out', 'team'] as const

/**
 * Everyone who takes part in an operation (`crewTakesPart`: approved crew and people added in teams) and opted out of
 * photos or of tagging, one row per person (their teams joined), by name. For the people who take photos and post.
 */
export async function crewMediaOptOuts(operationId: string, locale = 'en'): Promise<CrewMediaOptOutRow[]> {
  const rows = await db.select({
    userId: schema.users.id,
    name: schema.users.name,
    nickname: schema.users.nickname,
    email: schema.users.email,
    avatar: schema.users.avatar,
    photoOptOut: schema.users.photoOptOut,
    tagOptOut: schema.users.tagOptOut,
    teamName: schema.teams.name,
  }).from(schema.teamMembers)
    .innerJoin(schema.teams, eq(schema.teamMembers.teamId, schema.teams.id))
    .innerJoin(schema.users, eq(schema.users.id, schema.teamMembers.userId))
    .where(and(
      eq(schema.teams.ownerType, 'operation'),
      eq(schema.teams.ownerId, operationId),
      crewTakesPart(),
      or(eq(schema.users.photoOptOut, true), eq(schema.users.tagOptOut, true)),
    ))
    .orderBy(asc(schema.users.name), asc(schema.users.id), asc(schema.teams.id))

  const byUser = new Map<number, CrewMediaOptOutRow>()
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
const crewCsvCell = (value: string | boolean | null): string => {
  const text = typeof value === 'boolean' ? String(value) : value ?? ''
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

/**
 * The opt-outs as CSV (a header row, then one row per person, CRLF line ends), with a BOM so spreadsheets read UTF-8.
 * `origin` is the app's public origin: an avatar uploaded to the app (a path on it) becomes an absolute URL there.
 */
export function crewMediaOptOutsCsv(rows: CrewMediaOptOutRow[], options: { origin?: string } = {}): string {
  const lines = [
    CREW_MEDIA_OPT_OUT_COLUMNS.join(','),
    ...rows.map(row => [row.name, row.nickname, row.email, absoluteUserAvatarUrl(row.avatar, options.origin), row.photoOptOut, row.tagOptOut, row.teams.join('; ')].map(crewCsvCell).join(',')),
  ]
  return `\uFEFF${lines.join('\r\n')}\r\n`
}
