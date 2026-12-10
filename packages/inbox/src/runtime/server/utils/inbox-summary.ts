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
  return context.inboxThreadSummary ??= cachedInboxThreadCounts(event, userId)
}

// The counts from the server cache (the `cache` storage mount, which the host app picks), one entry per user, kept 30 s:
// they depend on the caller's mailboxes and roles, and both come from the user.
const cachedInboxThreadCounts = defineCachedFunction((event: H3Event, userId: number) => countInboxThreads(event, userId), {
  name: 'inbox-thread-summary',
  maxAge: 30,
  swr: false,
  getKey: (_event: H3Event, userId: number) => `u${userId}`,
})

async function countInboxThreads(event: H3Event, userId: number): Promise<InboxSummaryDto> {
  const mailboxes = await inboxReadableMailboxes(event)
  if (!mailboxes.length) return { unassigned: 0, mine: 0, mailboxes: 0, canOpenAdmin: false }
  const roles = await inboxCallerRoles(event)
  const base = and(
    inArray(schema.inboxThreads.mailboxId, mailboxes.map(mailbox => mailbox.id)),
    inArray(schema.inboxThreads.status, ['open', 'pending']),
    roles.length ? or(isNull(schema.inboxThreads.hiddenBelow), inArray(schema.inboxThreads.hiddenBelow, roles)) : isNull(schema.inboxThreads.hiddenBelow),
  )
  const [[unassigned], [mine], canOpenAdmin] = await Promise.all([
    db.select({ total: count() }).from(schema.inboxThreads).where(and(base, isNull(schema.inboxThreads.assigneeId))),
    db.select({ total: count() }).from(schema.inboxThreads).where(and(base, eq(schema.inboxThreads.assigneeId, userId))),
    inboxCanOpenAdmin(event),
  ])
  return { unassigned: Number(unassigned?.total ?? 0), mine: Number(mine?.total ?? 0), mailboxes: mailboxes.length, canOpenAdmin }
}

/**
 * Whether the caller can open the staff thread list: the page is on and, when the admin area is guarded
 * (`public.admin.permission`, set by `@frigear-nu/admin` with authorization), they hold that permission. The list itself
 * needs `inbox:read`, which every caller of the summary passed.
 */
async function inboxCanOpenAdmin(event: H3Event): Promise<boolean> {
  const pub = useRuntimeConfig().public as { inbox?: { pages?: { admin?: string } }, admin?: { permission?: string } }
  if (!pub.inbox?.pages?.admin) return false
  const guard = pub.admin?.permission
  // A host's own permission name, so not one of the typed keys.
  return guard ? allows(event, guard as Parameters<typeof allows>[1]) : true
}

/** The staff thread list filtered by `assignee` (`none` or `me`), for the admin dashboard's links. */
export function inboxAdminListTo(assignee: 'none' | 'me'): string | undefined {
  const admin = (useRuntimeConfig().public as { inbox?: { pages?: { admin?: string } } }).inbox?.pages?.admin
  return admin ? `${admin}?assignee=${assignee}` : undefined
}
