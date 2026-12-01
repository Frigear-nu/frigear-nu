// The `event` grant kind, framework free: its schema and which ticket it admits, shared by the server kind
// (`server/grants/event.ts`) and the unit tests.
import { z } from 'zod'
import type { EventGrant, EventGrantStatus } from '../../types'

export const EVENT_GRANT_STATUSES = ['paid', 'checked-in', 'not-checked-in'] as const satisfies readonly EventGrantStatus[]

/** The most ticket types one grant may name. */
export const EVENT_GRANT_MAX_TICKET_TYPES = 50

export const eventGrantSchema: z.ZodType<EventGrant> = z.strictObject({
  kind: z.literal('event'),
  eventId: z.string().trim().min(1).max(64),
  status: z.enum(EVENT_GRANT_STATUSES).optional(),
  ticketTypeIds: z.array(z.string().trim().min(1).max(64)).max(EVENT_GRANT_MAX_TICKET_TYPES).optional(),
})

/** The fields of a ticket the grant looks at. */
export type EventGrantTicket = {
  eventId: string
  ticketTypeId: string
  status: string
  checkedInAt: Date | string | null
}

/**
 * Whether `ticket` admits its holder under `grant`: a paid ticket to the grant's event, of one of its ticket types (all
 * when none or an empty list is named), checked in or not as `status` asks (`paid`, the default, takes both).
 */
export function eventGrantAdmits(grant: EventGrant, ticket: EventGrantTicket): boolean {
  if (ticket.eventId !== grant.eventId || ticket.status !== 'paid') return false
  if (grant.ticketTypeIds?.length && !grant.ticketTypeIds.includes(ticket.ticketTypeId)) return false
  const checkedIn = ticket.checkedInAt !== null && ticket.checkedInAt !== undefined
  if (grant.status === 'checked-in') return checkedIn
  if (grant.status === 'not-checked-in') return !checkedIn
  return true
}
