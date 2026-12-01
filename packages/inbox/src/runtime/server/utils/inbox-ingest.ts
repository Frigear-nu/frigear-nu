import type { H3Event } from 'h3'
import { db, schema } from '@nuxthub/db'
import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import { newId } from '@frigear-nu/module-kit/id'
import { inboxThreadSearchText } from './inbox-search'
import type { InboxInboundMessage, InboxMessageDto, InboxThreadDto, InboxThreadStatus } from '../../../types'
import { toInboxMessageDto, toInboxThreadDto } from './inbox-dto'
import { INBOX_MAX_REFERENCES, messageIdExternalIds, outboundEmailExternalId, referenceExternalIds, threadCandidates } from '../../utils/email-routing'
import type { InboxChannelAccountRow, InboxContactRow, InboxThreadRow } from './inbox-dto'

export type InboxReceiveResult
  = | { status: 'received', thread: InboxThreadDto, message: InboxMessageDto }
    | { status: 'duplicate', messageId: string }
    | { status: 'ignored', reason: 'no_account' | 'disabled' | 'removed' }

/** Control characters (CR, LF, tabs, ...) become a space, so a subject can never carry a header line. */
export function inboxCleanText(value: string): string {
  // eslint-disable-next-line no-control-regex -- matching control characters is the point
  return value.replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]+/g, ' ').replace(/ {2,}/g, ' ').trim()
}

/** A stored subject: one line, at most 500 characters, `null` when empty. */
export function inboxCleanSubject(value: string | null | undefined): string | null {
  return value ? inboxCleanText(value).slice(0, 500) || null : null
}

/** The start of a message for the thread list. */
export function inboxPreview(body: string): string | null {
  return inboxCleanText(body).slice(0, 160) || null
}

/** Addresses are compared lower case for email (and the form slug), as stored. */
export function inboxNormaliseAddress(channel: string, address: string): string {
  const trimmed = address.trim()
  return channel === 'email' || channel === 'form' ? trimmed.toLowerCase() : trimmed
}

/** The enabled account of a channel at `address` (or with `accountId`). */
export async function inboxFindAccount(channel: string, ref: { accountId?: string, address?: string }): Promise<InboxChannelAccountRow | undefined> {
  if (ref.accountId) {
    const [row] = await db.select().from(schema.inboxChannelAccounts).where(and(eq(schema.inboxChannelAccounts.id, ref.accountId), eq(schema.inboxChannelAccounts.channel, channel))).limit(1)
    return row
  }
  if (!ref.address) return undefined
  const [row] = await db.select().from(schema.inboxChannelAccounts)
    .where(and(eq(schema.inboxChannelAccounts.channel, channel), eq(schema.inboxChannelAccounts.address, inboxNormaliseAddress(channel, ref.address)))).limit(1)
  return row
}

/** The message stored under this provider id on this account, if any (webhook retries). */
async function existingMessageId(channelAccountId: string, externalId: string): Promise<string | undefined> {
  const [row] = await db.select({ id: schema.inboxMessages.id }).from(schema.inboxMessages)
    .where(and(eq(schema.inboxMessages.channelAccountId, channelAccountId), eq(schema.inboxMessages.externalId, externalId))).limit(1)
  return row?.id
}

/**
 * The contact behind a channel identity, created on first contact. A detail they did not have is filled in; their name
 * is only replaced by an authenticated message, so an unverified sender cannot rename someone else's contact, and the
 * user id is only taken from an authenticated message: an unverified one never links a contact to an account.
 */
async function upsertContact(channel: string, input: InboxInboundMessage['contact'], authenticated: boolean): Promise<InboxContactRow> {
  const where = and(eq(schema.inboxContacts.channel, channel), eq(schema.inboxContacts.externalId, input.externalId))
  await db.insert(schema.inboxContacts).values({
    id: newId('icn'),
    channel,
    externalId: input.externalId,
    name: input.name ?? null,
    email: input.email ?? null,
    phone: input.phone ?? null,
    userId: authenticated ? input.userId ?? null : null,
  }).onConflictDoNothing()
  const [row] = await db.select().from(schema.inboxContacts).where(where).limit(1)
  const changes: Partial<typeof schema.inboxContacts.$inferInsert> = {}
  if (input.name && input.name !== row!.name && (authenticated || !row!.name)) changes.name = input.name
  if (input.email && !row!.email) changes.email = input.email
  if (input.phone && !row!.phone) changes.phone = input.phone
  if (authenticated && input.userId && !row!.userId) changes.userId = input.userId
  if (!Object.keys(changes).length) return row!
  const [updated] = await db.update(schema.inboxContacts).set(changes).where(eq(schema.inboxContacts.id, row!.id)).returning()
  return updated!
}

/**
 * The threads of the stored messages of this account a message answers (`references`, provider ids without the
 * channel prefix), in the order of `references`.
 */
async function referencedThreads(account: InboxChannelAccountRow, references: readonly string[] | undefined): Promise<string[]> {
  const ids = (references ?? []).slice(0, INBOX_MAX_REFERENCES)
  if (!ids.length) return []
  const candidates = ids.flatMap(id => messageIdExternalIds(account.channel, id))
  const rows = await db.select({ externalId: schema.inboxMessages.externalId, threadId: schema.inboxMessages.threadId }).from(schema.inboxMessages)
    .where(and(eq(schema.inboxMessages.channelAccountId, account.id), inArray(schema.inboxMessages.externalId, candidates)))
  const byExternalId = new Map(rows.map(row => [row.externalId, row.threadId]))
  // Our own replies with a Message-ID of ours (`email:out:<id>`), in any thread of this mailbox: a contact form thread is
  // answered by email from another account than the one the answer comes back to.
  if (account.channel === 'email') {
    const outgoing = ids.map(outboundEmailExternalId)
    const sent = await db.select({ externalId: schema.inboxMessages.externalId, threadId: schema.inboxMessages.threadId }).from(schema.inboxMessages)
      .innerJoin(schema.inboxThreads, eq(schema.inboxThreads.id, schema.inboxMessages.threadId))
      .where(and(eq(schema.inboxThreads.mailboxId, account.mailboxId), eq(schema.inboxMessages.direction, 'out'), inArray(schema.inboxMessages.externalId, outgoing)))
    for (const row of sent) byExternalId.set(row.externalId, row.threadId)
  }
  return ids.flatMap(id => referenceExternalIds(account.channel, id).map(externalId => byExternalId.get(externalId)).filter((threadId): threadId is string => !!threadId))
}

/**
 * The thread a message belongs to. Only an authenticated message (a verified sender) joins an existing thread. The
 * threads it names are tried in order (`threadCandidates`): the reply address it was sent to (`threadHint`), the
 * thread of a stored message of this account it answers (`references`: `In-Reply-To`, then `References`), then the
 * `[ibt_...]` subject marker. The first one in the same mailbox whose contact is the sender, or has the sender's email
 * address (a contact form thread answered by email), decides: the message joins it, unless retention or an erase
 * anonymised it, then it starts a new thread (a blanked thread never takes new content, and retention would never look
 * at it again). A named thread that fails the checks is skipped. Without one, the message joins the contact's latest
 * thread on this channel that is not closed. Anything else starts a new thread.
 */
async function threadFor(account: InboxChannelAccountRow, contact: InboxContactRow, inbound: InboxInboundMessage, authenticated: boolean, now: Date): Promise<InboxThreadRow> {
  let joinLatest = authenticated || inbound.callerId === true
  // A caller ID only joins a thread of the same channel account (the number it was sent to).
  const sameAccount = !authenticated && inbound.callerId === true
  if (authenticated) {
    const named = threadCandidates({
      threadHint: inbound.threadHint,
      referencedThreads: await referencedThreads(account, inbound.references),
      subjectThreadId: inbound.threadId,
    })
    for (const id of named) {
      const [thread] = await db.select().from(schema.inboxThreads)
        .where(and(eq(schema.inboxThreads.id, id), eq(schema.inboxThreads.mailboxId, account.mailboxId))).limit(1)
      if (!thread || (thread.contactId !== contact.id && !(await sameEmail(thread.contactId, contact.email)))) continue
      if (!thread.anonymisedAt) return thread
      joinLatest = false
      break
    }
  }
  if (joinLatest) {
    const [latest] = await db.select().from(schema.inboxThreads)
      .where(and(eq(schema.inboxThreads.mailboxId, account.mailboxId), eq(schema.inboxThreads.contactId, contact.id), eq(schema.inboxThreads.channel, account.channel), inArray(schema.inboxThreads.status, ['open', 'pending']), isNull(schema.inboxThreads.anonymisedAt), sameAccount ? eq(schema.inboxThreads.channelAccountId, account.id) : undefined))
      .orderBy(desc(schema.inboxThreads.lastMessageAt)).limit(1)
    if (latest) return latest
  }
  const [created] = await db.insert(schema.inboxThreads).values({
    id: newId('ibt'),
    mailboxId: account.mailboxId,
    contactId: contact.id,
    channelAccountId: account.id,
    channel: account.channel,
    subject: inboxCleanSubject(inbound.subject),
    searchText: inboxThreadSearchText({ subject: inboxCleanSubject(inbound.subject) }),
    status: 'open',
    lastMessageAt: now,
  }).returning()
  return created!
}

/** Whether the contact `contactId` has this (non-empty) email address. */
async function sameEmail(contactId: string, email: string | null): Promise<boolean> {
  if (!email) return false
  const [row] = await db.select({ email: schema.inboxContacts.email }).from(schema.inboxContacts).where(eq(schema.inboxContacts.id, contactId)).limit(1)
  return !!row?.email && row.email.toLowerCase() === email.toLowerCase()
}

/**
 * Stores an inbound message of `channel`: finds the account, the contact and the thread (`authenticated` decides
 * whether it may join an existing one), stores the message once per
 * provider id and channel account, reopens a closed or pending thread and fires `inbox:message:received` (and
 * `inbox:thread:status-changed` when the status moved). A message delivered twice answers `duplicate`; one for an
 * address no enabled account has answers `ignored`, and so does a replay of a message retention or an erase removed
 * (`removed`, see `inboxTombstoneThreads`), so a provider stops retrying either.
 */
export async function inboxReceive(event: H3Event, channel: string, inbound: InboxInboundMessage, account?: InboxChannelAccountRow): Promise<InboxReceiveResult> {
  const target = account ?? await inboxFindAccount(channel, { accountId: inbound.accountId, address: inbound.address })
  if (!target) return { status: 'ignored', reason: 'no_account' }
  if (!target.enabled) return { status: 'ignored', reason: 'disabled' }
  const externalId = `${channel}:${inbound.externalId}`
  const known = await existingMessageId(target.id, externalId)
  if (known) return { status: 'duplicate', messageId: known }
  if (await inboxIsTombstoned(target.id, externalId)) return { status: 'ignored', reason: 'removed' }

  const now = new Date()
  const authenticated = inbound.authenticated === true
  const contact = await upsertContact(channel, inbound.contact, authenticated)
  const thread = await threadFor(target, contact, inbound, authenticated, now)

  const [message] = await db.insert(schema.inboxMessages).values({
    id: newId('ibm'),
    threadId: thread.id,
    direction: 'in',
    body: inbound.body,
    attachments: inbound.attachments ?? [],
    cc: inbound.cc?.length ? inbound.cc : null,
    channelAccountId: target.id,
    externalId,
    // Who sent it: the thread may be another contact's (an email answer to a contact form thread).
    contactId: contact.id,
    authenticated,
    createdAt: now,
    createdAtMs: now.getTime(),
  }).onConflictDoNothing().returning()
  // Another delivery of the same message won the race.
  if (!message) return { status: 'duplicate', messageId: (await existingMessageId(target.id, externalId)) ?? '' }

  const from = thread.status as InboxThreadStatus
  const to: InboxThreadStatus = 'open'
  const [updated] = await db.update(schema.inboxThreads)
    .set({ lastMessageAt: now, status: to, preview: inboxPreview(inbound.body), ...(!thread.subject && inbound.subject ? { subject: inboxCleanSubject(inbound.subject), searchText: inboxThreadSearchText({ subject: inboxCleanSubject(inbound.subject) }) } : {}) })
    .where(eq(schema.inboxThreads.id, thread.id)).returning()
  const threadDto = toInboxThreadDto(updated!)
  const messageDto = toInboxMessageDto(message)
  const hooks = useNitroApp().hooks
  if (from !== to) await hooks.callHook('inbox:thread:status-changed', { event, thread: threadDto, from, to })
  await hooks.callHook('inbox:message:received', { event, thread: threadDto, message: messageDto })
  return { status: 'received', thread: threadDto, message: messageDto }
}

/** Stores a batch of inbound messages one by one; a failure of one is logged and counted, the others still go in. */
export async function inboxReceiveAll(event: H3Event, channel: string, messages: InboxInboundMessage[]): Promise<{ received: number, duplicates: number, ignored: number, failed: number }> {
  const counts = { received: 0, duplicates: 0, ignored: 0, failed: 0 }
  for (const message of messages) {
    try {
      const result = await inboxReceive(event, channel, message)
      if (result.status === 'received') counts.received++
      else if (result.status === 'duplicate') counts.duplicates++
      else counts.ignored++
    }
    catch (error) {
      counts.failed++
      console.error(`[inbox] could not store a ${channel} message`, error)
    }
  }
  return counts
}
