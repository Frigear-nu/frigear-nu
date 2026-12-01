import { db, schema } from '@nuxthub/db'
import { and, asc, count, eq, gte } from 'drizzle-orm'
import { isoDate } from '@frigear-nu/module-kit/server'
import type { UpcomingEventsDto } from '../../../../types'
import { eventsListFilter } from '../../utils/admin'

const LIMIT = 5

// The next published events and how many there are, for the admin dashboard.
export default defineEventHandler(async (event): Promise<UpcomingEventsDto> => {
  const principal = await authorize(event, 'events:manage')

  const upcoming = and(
    eq(schema.events.status, 'published'),
    gte(schema.events.startsAt, new Date()),
    await eventsListFilter(event, principal),
  )
  const [[total], rows] = await Promise.all([
    db.select({ value: count() }).from(schema.events).where(upcoming),
    db.select({
      id: schema.events.id,
      name: schema.events.name,
      location: schema.events.location,
      startsAt: schema.events.startsAt,
    }).from(schema.events).where(upcoming).orderBy(asc(schema.events.startsAt)).limit(LIMIT),
  ])
  return {
    total: total?.value ?? 0,
    items: rows.map(row => ({ id: row.id, name: row.name, location: row.location ?? null, startsAt: isoDate(row.startsAt) })),
  }
})
