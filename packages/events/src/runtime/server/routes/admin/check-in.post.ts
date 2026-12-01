import { db, schema } from '@nuxthub/db'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { conflict, notFound } from '@frigear-nu/module-kit/server'
import type { CheckInResponse } from '../../../../types'
import { authorizeEventsRecord } from '../../utils/admin'

const bodySchema = z.object({ code: z.string().min(1) })

// Idempotent: scanning an already checked-in ticket reports `alreadyCheckedIn` and its first scan time.
export default defineEventHandler(async (event): Promise<CheckInResponse> => {
  const { user } = await authorize(event, 'events:manage')
  const userId = user.id
  const { code } = await readValidatedBody(event, bodySchema.parse)

  const [ticket] = await db.select().from(schema.eventTickets).where(eq(schema.eventTickets.code, code)).limit(1)
  if (!ticket) throw notFound('Unknown ticket code.')
  // Policies of `events:manage` see the ticket's event, not the ticket.
  await authorizeEventsRecord(event, ticket.eventId)
  if (ticket.status !== 'paid') throw conflict(`This ticket is ${ticket.status}, not valid for entry.`, { status: ticket.status })

  const [claimed] = await db.update(schema.eventTickets)
    .set({ checkedInAt: new Date(), checkedInBy: userId })
    .where(and(eq(schema.eventTickets.id, ticket.id), isNull(schema.eventTickets.checkedInAt)))
    .returning()

  const row = claimed ?? (await db.select().from(schema.eventTickets).where(eq(schema.eventTickets.id, ticket.id)).limit(1))[0]!
  const [dto] = await toTicketDtos([row])
  // Only the first scan checks the ticket in: a repeated scan is no new happening.
  if (claimed) await useNitroApp().hooks.callHook('events:ticket:checked-in', { ticket: dto!, userId: row.userId, checkedInBy: userId })
  return { ok: true, alreadyCheckedIn: !claimed, checkedInAt: row.checkedInAt!.toISOString(), ticket: { ...dto!, code: null } }
})
