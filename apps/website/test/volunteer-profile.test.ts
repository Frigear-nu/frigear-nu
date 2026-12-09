import { describe, expect, it } from 'vitest'
import { getTableConfig, integer, sqliteTable, SQLiteSyncDialect, text } from 'drizzle-orm/sqlite-core'
import type { SQL } from 'drizzle-orm'
import { MEDIA_BADGE_LABEL_KEYS, PEOPLE_NUMBER_MAX_LENGTH, mediaBadges, normalizePeopleNumber, peopleNumberField, volunteerProfileApi } from '../shared/volunteer-profile'
import { addVolunteerProfileBadges, hidePhotoOptOutAvatars, volunteerProfileDtoFields, volunteerProfileListConditions, volunteerProfileWristbandIdentity } from '../server/utils/volunteer-profile'
import { MEDIA_OPT_OUT_COLUMNS, mediaOptOutPeople, mediaOptOutsCsv } from '../server/volunteer-profile/media-opt-outs-csv'
import { users as extendedUsers } from '../server/db/extend.sqlite'

// Stands in for `schema.users` (the merged table): only the columns the rules read.
const users = sqliteTable('users', {
  id: integer().primaryKey(),
  peopleNumber: text('people_number'),
  photoOptOut: integer('photo_opt_out', { mode: 'boolean' }).notNull().default(false),
  tagOptOut: integer('tag_opt_out', { mode: 'boolean' }).notNull().default(false),
})
const dialect = new SQLiteSyncDialect()
const query = (condition: SQL) => {
  const { sql, params } = dialect.sqlToQuery(condition)
  return { sql, params }
}
const render = (conditions: SQL[]) => conditions.map(query)

describe('the users extension', () => {
  it('adds the columns and index migration 0034 created', () => {
    const config = getTableConfig(extendedUsers)
    expect(config.columns.map(column => column.name).sort()).toEqual(['peopleNumber', 'photoOptOut', 'tagOptOut'])
    expect(config.columns.find(column => column.name === 'photoOptOut')?.notNull).toBe(true)
    expect(config.indexes.map(index => index.config.name)).toEqual(['users_people_number_idx'])
  })
})

describe('people number rules', () => {
  it('stores a trimmed number, or null', () => {
    expect(normalizePeopleNumber('  A-42 ')).toBe('A-42')
    expect(normalizePeopleNumber('   ')).toBeNull()
    expect(normalizePeopleNumber(null)).toBeNull()
  })

  it('accepts at most 64 characters on one line, and clears with empty or null', () => {
    expect(peopleNumberField().parse(' 1234 ')).toBe('1234')
    expect(peopleNumberField().parse('')).toBeNull()
    expect(peopleNumberField().parse(null)).toBeNull()
    expect(peopleNumberField().parse('x'.repeat(PEOPLE_NUMBER_MAX_LENGTH))).toHaveLength(64)
    expect(peopleNumberField().safeParse('x'.repeat(PEOPLE_NUMBER_MAX_LENGTH + 1)).success).toBe(false)
    expect(peopleNumberField().safeParse('12\n34').success).toBe(false)
  })

  it('builds the routes', () => {
    expect(volunteerProfileApi.adminUser(7)).toBe('/api/admin/users/7/volunteer-profile')
    expect(volunteerProfileApi.mediaOptOuts('op 1')).toBe('/api/admin/crew/operations/op%201/media-opt-outs')
  })
})

describe('mediaBadges', () => {
  it('badges each opt-out, 0/1 from sqlite included', () => {
    expect(mediaBadges({ photoOptOut: 1, tagOptOut: 0 })).toEqual([
      { key: 'noPhotos', labelKey: MEDIA_BADGE_LABEL_KEYS.noPhotos, label: 'No photos', icon: 'i-lucide-camera-off', color: 'warning' },
    ])
    expect(mediaBadges({ photoOptOut: false, tagOptOut: true }).map(badge => badge.key)).toEqual(['noTagging'])
    expect(mediaBadges(undefined)).toEqual([])
  })
})

describe('users:dto', () => {
  const row = { id: 1, peopleNumber: 'P-1', photoOptOut: 1, tagOptOut: 0 }

  it('gives staff the number, the opt-outs and badges after the others', () => {
    const other = { key: 'member', labelKey: 'x', label: 'Member' }
    expect(volunteerProfileDtoFields('admin', row, [other])).toEqual({
      peopleNumber: 'P-1',
      photoOptOut: true,
      tagOptOut: false,
      badges: [other, expect.objectContaining({ key: 'noPhotos' })],
    })
  })

  it('gives the user their own fields, without badges', () => {
    expect(volunteerProfileDtoFields('profile', { id: 1, peopleNumber: null, photoOptOut: 0, tagOptOut: 1 })).toEqual({ peopleNumber: null, photoOptOut: false, tagOptOut: true })
  })

  it('gives refs only the opt-outs', () => {
    expect(volunteerProfileDtoFields('ref', row)).toEqual({ photoOptOut: true, tagOptOut: false })
  })
})

describe('users:admin:list', () => {
  it('matches a search on the exact people number', () => {
    const { search, filters } = volunteerProfileListConditions({ q: ' P-1 ' }, users)
    expect(render(search)).toEqual([{ sql: '"users"."people_number" = ?', params: ['P-1'] }])
    expect(filters).toEqual([])
  })

  it('filters by opt-out, and ignores an unknown one', () => {
    expect(render(volunteerProfileListConditions({ mediaOptOut: 'photo' }, users).filters)).toEqual([{ sql: '"users"."photo_opt_out" = ?', params: [1] }])
    expect(render(volunteerProfileListConditions({ mediaOptOut: 'tag' }, users).filters)).toEqual([{ sql: '"users"."tag_opt_out" = ?', params: [1] }])
    expect(volunteerProfileListConditions({ mediaOptOut: 'video', q: '' }, users)).toEqual({ search: [], filters: [] })
  })
})

describe('operations:wristbands:identities', () => {
  const identity = volunteerProfileWristbandIdentity(users)

  it('reads a peopleNumber column under its aliases, normalized', () => {
    expect(identity.column).toBe('peopleNumber')
    expect(identity.aliases).toEqual(['peoplenumber', 'personnumber', 'people_number'])
    expect(identity.normalize(' 42 ')).toBe('42')
    expect(identity.normalize('  ')).toBeNull()
  })

  it('matches inside the import query and keys loaded users', () => {
    expect(query(identity.where(['1', '2']))).toEqual({ sql: '"users"."people_number" in (?, ?)', params: ['1', '2'] })
    expect(identity.key({ id: 1, peopleNumber: ' 42 ' })).toBe('42')
    expect(identity.key({ id: 2, peopleNumber: null })).toBeNull()
  })
})

describe('crew:members and teams:public:members', () => {
  it('badges each member from their own user row', () => {
    const members = [{ badges: [] }, { badges: [{ key: 'other', labelKey: 'x', label: 'Other' }] }]
    addVolunteerProfileBadges(members, [{ tagOptOut: true }, { photoOptOut: false }])
    expect(members.map(member => member.badges.map(badge => badge.key))).toEqual([['noTagging'], ['other']])
  })

  it('hides the avatar of someone who opted out of photos', () => {
    const members = [{ avatar: 'a.png' }, { avatar: 'b.png' }]
    hidePhotoOptOutAvatars(members, [{ photoOptOut: true }, { photoOptOut: false, tagOptOut: true }])
    expect(members).toEqual([{ avatar: null }, { avatar: 'b.png' }])
  })
})

describe('the photo opt-out export', () => {
  const row = (userId: number, name: string, team: string | Record<string, string> | null, extra: Partial<Parameters<typeof mediaOptOutPeople>[0][number]> = {}) => ({
    userId, name, nickname: null, email: `${name.toLowerCase()}@example.com`, avatar: null, photoOptOut: 1, tagOptOut: 0, teamName: team, ...extra,
  })

  it('joins a person\'s teams in the export\'s language', () => {
    const people = mediaOptOutPeople([
      row(1, 'Ada', { da: 'Bar', en: 'Bar crew' }),
      row(1, 'Ada', { da: 'Scene', en: 'Stage' }),
      row(1, 'Ada', { da: 'Scene', en: 'Stage' }),
      row(2, 'Bo', null, { photoOptOut: 0, tagOptOut: 1 }),
    ], 'da')
    expect(people).toEqual([
      { userId: 1, name: 'Ada', nickname: null, email: 'ada@example.com', avatar: null, photoOptOut: true, tagOptOut: false, teams: ['Bar', 'Scene'] },
      { userId: 2, name: 'Bo', nickname: null, email: 'bo@example.com', avatar: null, photoOptOut: false, tagOptOut: true, teams: [] },
    ])
  })

  it('writes CSV with a BOM, CRLF, absolute avatars and formula-safe cells', () => {
    const csv = mediaOptOutsCsv([
      { userId: 1, name: '=Ada', nickname: 'A, "the" one', email: 'ada@example.com', avatar: '/api/users/avatars/1/avatar-abcd.webp', photoOptOut: true, tagOptOut: false, teams: ['Bar', 'Stage'] },
    ], { origin: 'https://frigear.example' })
    expect(csv).toBe(`\uFEFF${MEDIA_OPT_OUT_COLUMNS.join(',')}\r\n'=Ada,"A, ""the"" one",ada@example.com,https://frigear.example/api/users/avatars/1/avatar-abcd.webp,true,false,Bar; Stage\r\n`)
  })
})
