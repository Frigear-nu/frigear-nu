import { db, schema } from '@nuxthub/db'
import { and, count, gte, lt } from 'drizzle-orm'
import type { UsersAdminStatsDto } from '../../../../types'

const DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000

// Headline numbers for the admin dashboard: everyone, who signed up in the last 30 days, and in the 30 days before
// (the trend).
export default defineEventHandler(async (event): Promise<UsersAdminStatsDto> => {
  await authorizeUsersAdmin(event, 'list')
  return cachedUsersAdminStats()
})

// From the server cache (the `cache` storage mount, which the host app picks): the same for every caller, so one entry
// for everyone, kept 5 minutes.
const cachedUsersAdminStats = defineCachedFunction(async (): Promise<UsersAdminStatsDto> => {
  const now = Date.now()
  const since = new Date(now - DAYS * DAY_MS)
  const before = new Date(now - 2 * DAYS * DAY_MS)
  const [[total], [recent], [previous]] = await Promise.all([
    db.select({ value: count() }).from(schema.users),
    db.select({ value: count() }).from(schema.users).where(gte(schema.users.createdAt, since)),
    db.select({ value: count() }).from(schema.users).where(and(gte(schema.users.createdAt, before), lt(schema.users.createdAt, since))),
  ])
  return { total: total?.value ?? 0, newUsers: recent?.value ?? 0, previous: previous?.value ?? 0, days: DAYS }
}, { name: 'users-admin-stats', maxAge: 300, swr: false, getKey: () => 'all' })
