import { db, schema } from '@nuxthub/db'
import { and, eq, inArray } from 'drizzle-orm'
import { defineGrantKind } from '@frigear-nu/auth/grants'
import { inChunks } from '@frigear-nu/module-kit/server'
import type { EventGrant } from '../../../types'
import { eventGrantAdmits, eventGrantSchema } from '../../utils/grants'

const ticketColumns = {
  userId: schema.eventTickets.userId,
  eventId: schema.eventTickets.eventId,
  ticketTypeId: schema.eventTickets.ticketTypeId,
  status: schema.eventTickets.status,
  checkedInAt: schema.eventTickets.checkedInAt,
}

// The `event` grant kind of `@frigear-nu/auth`: the holders of a paid ticket to one event, optionally only those checked
// in (or not) and of some ticket types. It reads `event_tickets` only, never the request, so tasks (the deliver task of
// campaigns) can list its members with a system event.
export default defineGrantKind<EventGrant>('event', {
  schema: eventGrantSchema,
  async matches({ user, grant }) {
    const userId = Number(user?.id)
    if (!user || !Number.isInteger(userId)) return false
    const tickets = await db.select(ticketColumns).from(schema.eventTickets)
      .where(and(eq(schema.eventTickets.userId, userId), eq(schema.eventTickets.eventId, grant.eventId), eq(schema.eventTickets.status, 'paid')))
    return tickets.some(ticket => eventGrantAdmits(grant, ticket))
  },
  async members({ grants }) {
    const eventIds = [...new Set(grants.map(grant => grant.eventId))]
    // Every paid ticket of the events named, one query per chunk of events; the grants narrow them in memory.
    const tickets = await inChunks(eventIds, chunk => db.select(ticketColumns).from(schema.eventTickets)
      .where(and(inArray(schema.eventTickets.eventId, chunk), eq(schema.eventTickets.status, 'paid'))))
    const ids = new Set<number>()
    for (const ticket of tickets) {
      if (grants.some(grant => eventGrantAdmits(grant, ticket))) ids.add(ticket.userId)
    }
    return ids
  },
  async validate({ grant }) {
    const [event] = await db.select({ id: schema.events.id }).from(schema.events).where(eq(schema.events.id, grant.eventId)).limit(1)
    if (!event) return 'This event does not exist.'
    if (!grant.ticketTypeIds?.length) return undefined
    const types = await db.select({ id: schema.eventTicketTypes.id }).from(schema.eventTicketTypes)
      .where(eq(schema.eventTicketTypes.eventId, grant.eventId))
    const known = new Set(types.map(type => type.id))
    return grant.ticketTypeIds.every(id => known.has(id)) ? undefined : 'A ticket type is not one of this event\'s.'
  },
})
