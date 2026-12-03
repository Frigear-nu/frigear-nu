import type { H3Event } from 'h3'
import { db, schema } from '@nuxthub/db'
import { and, count, eq, inArray, isNull, or } from 'drizzle-orm'
import type { InboxSummaryDto } from '../../../types'

/**
 * Open or pending threads nobody has, and those assigned to the caller, in the mailboxes they read and among the threads
 * not hidden from them. For a caller who passed `authorize(event, inbox:read)`; once per request (the summary route and
 * the admin dashboard's checks share it).
 */
export function inboxThreadSummary(event: H3Event, userId: number): Promise<InboxSummaryDto> {
  const context = event.context as { inboxThreadSummary?: Promise<InboxSummaryDto> }
  return context.inboxThreadSummary ??= countInboxThreads(event, userId)
}

async function countInboxThreads(event: H3Event, userId: number): Promise<InboxSummaryDto> {
  const mailboxes = await inboxReadableMailboxes(event)
  if (!mailboxes.length) return { unassigned: 0, mine: 0, mailboxes: 0 }
  const roles = await inboxCallerRoles(event)
  const base = and(
    inArray(schema.inboxThreads.mailboxId, mailboxes.map(mailbox => mailbox.id)),
    inArray(schema.inboxThreads.status, ['open', 'pending']),
    roles.length ? or(isNull(schema.inboxThreads.hiddenBelow), inArray(schema.inboxThreads.hiddenBelow, roles)) : isNull(schema.inboxThreads.hiddenBelow),
  )
  const [[unassigned], [mine]] = await Promise.all([
    db.select({ total: count() }).from(schema.inboxThreads).where(and(base, isNull(schema.inboxThreads.assigneeId))),
    db.select({ total: count() }).from(schema.inboxThreads).where(and(base, eq(schema.inboxThreads.assigneeId, userId))),
  ])
  return { unassigned: Number(unassigned?.total ?? 0), mine: Number(mine?.total ?? 0), mailboxes: mailboxes.length }
}

/** The staff thread list filtered by `assignee` (`none` or `me`), for the admin dashboard's links. */
export function inboxAdminListTo(assignee: 'none' | 'me'): string | undefined {
  const admin = (useRuntimeConfig().public as { inbox?: { pages?: { admin?: string } } }).inbox?.pages?.admin
  return admin ? `${admin}?assignee=${assignee}` : undefined
}
