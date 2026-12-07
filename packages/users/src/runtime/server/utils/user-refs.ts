import type { H3Event } from 'h3'
import { db, schema } from '@nuxthub/db'
import { asc, inArray, or } from 'drizzle-orm'
import { inChunks, likeContains, searchContains } from '@frigear-nu/module-kit/server'
import type { UserRef } from '../../../types'
import { extendUsersDtos, usersRowColumns } from './dto'

// The user lookups other modules need to show people: by id, and a name search for pickers. They only read; the routes
// that call them keep their own permission checks and decide which fields their DTOs copy (email and phone are personal
// data, behind the caller's `:pii` permission). They read every column but the credentials (`usersRowColumns`), so
// `users:dto` (`kind: 'ref'`) listeners copy their own columns into the refs without another query.

type UserRefRow = {
  id: number
  name: string | null
  email: string | null
  avatar: string | null
  phone: string | null
  locale: string | null
  nickname: string | null
}

const toUserRef = (row: UserRefRow): UserRef => ({
  id: Number(row.id),
  name: row.name ?? null,
  email: row.email ?? null,
  avatar: row.avatar ?? null,
  phone: row.phone || null,
  locale: row.locale || null,
  nickname: row.nickname || null,
})

/** The user ids among `ids`: whole numbers (numeric strings count), once each. */
function userIdsOf(ids: Iterable<number | string | null | undefined>): number[] {
  const unique = new Set<number>()
  for (const id of ids) {
    const numeric = typeof id === 'string' && id.trim() ? Number(id) : id
    if (typeof numeric === 'number' && Number.isSafeInteger(numeric)) unique.add(numeric)
  }
  return [...unique]
}

/**
 * Users by id: `id`, `name`, `email`, `avatar`, `phone`, `locale` (the language to write to them in), `nickname` and
 * whatever `users:dto` (`kind: 'ref'`) listeners add. Ids that are not whole numbers are skipped, and an unknown id is
 * missing from the map. Any number of ids works: they are looked up in D1-sized chunks. Pass the request as `event`
 * when there is one, for the listeners.
 */
export async function loadUserRefs(ids: Iterable<number | string | null | undefined>, options: { event?: H3Event } = {}): Promise<Map<number, UserRef>> {
  const unique = userIdsOf(ids)
  if (!unique.length) return new Map()
  const rows = await inChunks(unique, part => db.select(usersRowColumns()).from(schema.users).where(inArray(schema.users.id, part)))
  const refs = await extendUsersDtos(options.event, 'ref', rows, rows.map(row => toUserRef(row as UserRefRow)))
  return new Map(refs.map(ref => [ref.id, ref]))
}

/**
 * Users whose name contains `q` (case-insensitively, `Ø`/`Æ`/`Å` too: the folded `users.searchText`), by name, at most `limit` (20, at most 100). With `pii` the email
 * matches too and the refs carry `email` and `phone`; without it both are `null`, so the search cannot probe addresses.
 */
export async function searchUserRefs(q: string, options: { pii?: boolean, limit?: number, event?: H3Event } = {}): Promise<UserRef[]> {
  const term = q.trim()
  if (!term) return []
  const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? 20)))
  const rows = await db.select(usersRowColumns()).from(schema.users)
    .where(options.pii ? or(searchContains(schema.users.searchText, term), likeContains(schema.users.email, term)) : searchContains(schema.users.searchText, term))
    .orderBy(asc(schema.users.name), asc(schema.users.id))
    .limit(limit)
  const refs = rows.map(row => options.pii ? toUserRef(row as UserRefRow) : { ...toUserRef(row as UserRefRow), email: null, phone: null })
  return extendUsersDtos(options.event, 'ref', rows, refs)
}
