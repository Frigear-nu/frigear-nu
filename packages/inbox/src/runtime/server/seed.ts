import { schema } from '@nuxthub/db'
import { and, not, or, sql } from 'drizzle-orm'
import type { SQL, Table } from 'drizzle-orm'
import { defineSeed, matchSeedRows } from '@frigear-nu/module-kit/seed'
import type { SeedContext, SeedMarks } from '@frigear-nu/module-kit/seed'
import type { Grant, GrantRegistry } from '@frigear-nu/auth/grants'
import type { UsersSeedPersona } from '@frigear-nu/users'
import type { InboxAuditAction, InboxThreadStatus, Translated } from '../../types'
import { inboxMailboxGrantIssues } from '../utils/mailbox-grants'
import { inboxCleanSubject, inboxPreview } from './utils/inbox-ingest'
import {
  NEUTRAL_INBOX_CONVERSATIONS,
  NEUTRAL_INBOX_MAILBOXES,
  inboxSeedGrants,
  inboxSeedSettings,
  seedInboxFormSlug,
  seedInboxKey,
} from '../seed'
import type { InboxSeedConversation, InboxSeedSettings, InboxSeedText } from '../seed'

// The `teams` table exists only when `@frigear-nu/teams` is installed: inbox does not import it.
const teamsTable = (schema as unknown as Record<string, Table | undefined>).teams

/**
 * Mailboxes with their email and contact form accounts, and threads of messages between people and staff, with the
 * audit trail staff leave on them. Mailboxes come from `modules.inbox.mailboxes` in the app's seed config, else two
 * neutral ones (support and general questions), plus one owned by the first seeded team. Grants pass inbox's own rules
 * (`inboxMailboxGrantIssues`). Threads take a neutral conversation in the language of the person who wrote; their
 * messages are ordered (`createdAtMs`, epoch milliseconds), and `lastMessageAt` and `preview` come from the last message
 * that is not a note, as the routes keep them. Contacts get `@<seed domain>` emails and undialable numbers. Nothing is
 * sent: no message has a provider id. `searchText` is filled by the `reindex` step.
 */
export default defineSeed({
  name: 'inbox',
  dependsOn: ['users', 'teams'],
  optional: ['teams'],
  tables: [schema.inboxMailboxes, schema.inboxChannelAccounts, schema.inboxContacts, schema.inboxThreads, schema.inboxMessages, schema.inboxAudit],
  // Tombstones only record messages retention or an erase removed; the email cursors are the Gmail and IMAP drivers'
  // own state, which a seed must not fake.
  skip: ['inbox_tombstones', 'inbox_email_cursors'],
  settings: inboxSeedSettings,
  cleanup: {
    // What the app added on demo records, before the demo rows themselves: messages and audit entries on threads in a
    // demo mailbox or of a demo contact, tombstones of demo contacts, cursors of accounts on demo mailboxes, threads in
    // a demo mailbox or of a demo contact (the contact's foreign key would refuse its removal), and accounts added to a
    // demo mailbox.
    also: [
      matchSeedRows(schema.inboxMessages, (t, seed) => and(not(seed.marked(t.id)), or(sql`${t.threadId} in (${demoThreadIds(seed)})`, seed.marked(t.contactId)))!),
      matchSeedRows(schema.inboxAudit, (t, seed) => and(not(seed.marked(t.id)), or(seed.marked(t.threadId), seed.marked(t.mailboxId), seed.marked(t.contactId), sql`${t.threadId} in (${demoThreadIds(seed)})`))!),
      matchSeedRows(schema.inboxTombstones, (t, seed) => seed.marked(t.contactId)),
      matchSeedRows(schema.inboxEmailCursors, (t, seed) => sql`${t.channelAccountId} in (select ${schema.inboxChannelAccounts.id} from ${schema.inboxChannelAccounts} where ${seed.marked(schema.inboxChannelAccounts.mailboxId)})`),
      matchSeedRows(schema.inboxThreads, (t, seed) => and(not(seed.marked(t.id)), or(seed.marked(t.mailboxId), seed.marked(t.contactId)))!),
      matchSeedRows(schema.inboxChannelAccounts, (t, seed) => and(not(seed.marked(t.id)), seed.marked(t.mailboxId))!),
    ],
  },
  plan(ctx, settings) {
    const registry = grantsRegistry()
    const mailboxes = planMailboxes(ctx, settings, registry)
    if (!mailboxes.length) return
    const personas = ctx.services.users.personas()
    const staff = personas.filter(persona => persona.roles.some(role => settings.staffRoles.includes(role)))
    const personaIds = new Set(personas.map(persona => persona.user.id))
    const filler = ctx.refs(schema.users).where(user => !personaIds.has(user.id as number))
    planThreads(ctx, settings, mailboxes, staff, filler)
  },
  validate(plan) {
    const errors: string[] = []
    const registry = grantsRegistry()
    const mailboxes = new Map(plan.rows(schema.inboxMailboxes).map(row => [row.id, row]))
    for (const row of mailboxes.values()) {
      if (!INBOX_KEY.test(row.key)) errors.push(`inbox_mailboxes ${row.id}: "${row.key}" is not a valid key.`)
      for (const issue of inboxMailboxGrantIssues(registry, row.ownerType, (row.grants ?? []) as Grant[])) errors.push(`inbox_mailboxes ${row.id}: ${issue}`)
      if ((row.ownerType === 'platform') !== (row.ownerId === null || row.ownerId === undefined)) errors.push(`inbox_mailboxes ${row.id}: a platform mailbox has no owner id, a team mailbox has one.`)
    }
    const accounts = new Map(plan.rows(schema.inboxChannelAccounts).map(row => [row.id, row]))
    for (const row of accounts.values()) {
      if (!mailboxes.has(row.mailboxId)) errors.push(`inbox_channel_accounts ${row.id}: its mailbox is not seeded.`)
      if (row.channel !== 'email' && row.channel !== 'form') errors.push(`inbox_channel_accounts ${row.id}: only email and form accounts are seeded.`)
      if (row.address !== row.address.trim().toLowerCase()) errors.push(`inbox_channel_accounts ${row.id}: the address is not stored as inbox stores it.`)
    }
    const contacts = new Map(plan.rows(schema.inboxContacts).map(row => [row.id, row]))
    const threads = new Map(plan.rows(schema.inboxThreads).map(row => [row.id, row]))
    for (const row of threads.values()) {
      const contact = contacts.get(row.contactId)
      const account = row.channelAccountId ? accounts.get(row.channelAccountId) : undefined
      if (!mailboxes.has(row.mailboxId)) errors.push(`inbox_threads ${row.id}: its mailbox is not seeded.`)
      if (!contact) errors.push(`inbox_threads ${row.id}: its contact is not seeded.`)
      else if (contact.channel !== row.channel) errors.push(`inbox_threads ${row.id}: the contact is of another channel.`)
      if (!account || account.mailboxId !== row.mailboxId || account.channel !== row.channel) errors.push(`inbox_threads ${row.id}: the channel account is not a seeded ${row.channel} account of its mailbox.`)
      if (!STATUSES.includes(row.status as InboxThreadStatus)) errors.push(`inbox_threads ${row.id}: "${row.status}" is not a thread status.`)
    }
    const byThread = new Map<string, Array<typeof schema.inboxMessages.$inferInsert>>()
    for (const row of plan.rows(schema.inboxMessages)) {
      if (!threads.has(row.threadId)) errors.push(`inbox_messages ${row.id}: its thread is not seeded.`)
      if (!['in', 'out', 'note'].includes(row.direction)) errors.push(`inbox_messages ${row.id}: "${row.direction}" is not a direction.`)
      const ms = row.createdAtMs as number
      if (!Number.isInteger(ms) || ms < 1e12 || !(row.createdAt instanceof Date) || row.createdAt.getTime() !== ms) errors.push(`inbox_messages ${row.id}: createdAtMs must be createdAt in epoch milliseconds.`)
      if (row.direction === 'in' && !row.contactId) errors.push(`inbox_messages ${row.id}: an inbound message names its contact.`)
      if (row.direction !== 'in' && !row.authorId) errors.push(`inbox_messages ${row.id}: a reply or note names its author.`)
      if (row.direction === 'note' && row.channelAccountId) errors.push(`inbox_messages ${row.id}: a note goes through no account.`)
      if (row.externalId) errors.push(`inbox_messages ${row.id}: a seeded message has no provider id.`)
      const list = byThread.get(row.threadId) ?? []
      list.push(row)
      byThread.set(row.threadId, list)
    }
    for (const [id, thread] of threads) {
      const messages = byThread.get(id) ?? []
      if (!messages.length) errors.push(`inbox_threads ${id}: it has no messages.`)
      if (messages.some((message, index) => index > 0 && (message.createdAtMs as number) <= (messages[index - 1]!.createdAtMs as number))) errors.push(`inbox_threads ${id}: its messages are not in order.`)
      const last = messages.filter(message => message.direction !== 'note').at(-1)
      if (!last || (thread.lastMessageAt as Date).getTime() !== (last.createdAtMs as number)) errors.push(`inbox_threads ${id}: lastMessageAt is not its last message's time.`)
      if (!last || thread.preview !== inboxPreview(last.body)) errors.push(`inbox_threads ${id}: preview is not its last message's start.`)
    }
    for (const row of plan.rows(schema.inboxAudit)) {
      if (row.threadId && !threads.has(row.threadId)) errors.push(`inbox_audit ${row.id}: its thread is not seeded.`)
    }
    return errors
  },
})

type Context = SeedContext<InboxSeedSettings>
type UserRow = typeof schema.users.$inferInsert
type ContactRow = typeof schema.inboxContacts.$inferInsert

/** A seeded mailbox and the accounts it is reached on. */
type PlannedMailbox = { id: string, accounts: Array<{ id: string, channel: 'email' | 'form' }> }

const INBOX_KEY = /^[a-z0-9][\w.-]{0,63}$/i
const STATUSES: InboxThreadStatus[] = ['open', 'pending', 'closed']
const MINUTE = 60_000

/** The ids of threads in a demo mailbox or of a demo contact (seeded or added by the app), as a subquery. */
function demoThreadIds(seed: SeedMarks): SQL {
  const t = schema.inboxThreads
  return sql`select ${t.id} from ${t} where ${or(seed.marked(t.id), seed.marked(t.mailboxId), seed.marked(t.contactId))!}`
}

/** The configured mailboxes, or the neutral ones, and one of the first seeded team. */
function planMailboxes(ctx: Context, settings: InboxSeedSettings, registry: GrantRegistry): PlannedMailbox[] {
  const planned: PlannedMailbox[] = []
  const createdAt = ctx.at('-120d')
  const add = (key: string, values: { name: Translated, ownerType: 'platform' | 'team', ownerId: string | null, grants: Grant[], retentionDays?: number }, channels: ReadonlyArray<'email' | 'form'>, form?: string) => {
    const mailbox = ctx.row(schema.inboxMailboxes, { id: ctx.id('ibx'), key: seedInboxKey(key), ...values, retentionDays: values.retentionDays ?? null, createdAt, updatedAt: createdAt })
    const accounts = channels.map((channel) => {
      const address = channel === 'email' ? ctx.email(seedInboxKey(key)) : (form ?? seedInboxFormSlug(key)).trim().toLowerCase()
      const account = ctx.row(schema.inboxChannelAccounts, { id: ctx.id('ica'), mailboxId: mailbox.id, channel, address, config: {}, secretRef: null, enabled: true, createdAt, updatedAt: createdAt })
      return { id: account.id, channel }
    })
    planned.push({ id: mailbox.id, accounts })
  }

  if (settings.mailboxes) {
    for (const item of settings.mailboxes) {
      const grants = inboxSeedGrants(item.grants)
      const issues = inboxMailboxGrantIssues(registry, 'platform', grants)
      if (issues.length) throw new Error(`[inbox] modules.inbox.mailboxes "${item.key}": ${issues.join(' ')}`)
      add(item.key, { name: item.name, ownerType: 'platform', ownerId: null, grants, retentionDays: item.retentionDays }, item.channels ?? ['email'], item.form)
    }
  }
  else {
    // A neutral mailbox whose readers the app has no grant kind for (`role` without `@frigear-nu/authorization`) is left out.
    const grants = inboxSeedGrants(settings.readers ?? [`role:${settings.staffRoles[0]}`])
    if (!inboxMailboxGrantIssues(registry, 'platform', grants).length) {
      for (const item of NEUTRAL_INBOX_MAILBOXES) add(item.key, { name: ctx.t(item.name), ownerType: 'platform', ownerId: null, grants }, item.channels)
    }
  }

  // The first seeded team's mailbox: no grants, its leads read it.
  const team = settings.teamMailbox && teamsTable ? ctx.refs(teamsTable).first() : undefined
  if (team) add('team', { name: team.name as Translated, ownerType: 'team', ownerId: String(team.id), grants: [] }, ['email'])
  return planned
}

/** The text of a conversation in the person's language (`da`, else `en`), with the names filled in. */
const say = (text: InboxSeedText, locale: string, names: { name: string, staff: string }): string =>
  (locale === 'da' ? text.da : text.en).replace('{name}', names.name).replace('{staff}', names.staff)

const firstName = (name: string | null | undefined): string => name?.trim().split(/\s+/)[0] ?? ''

type Step = { direction: 'in' | 'out' | 'note', part: keyof Omit<InboxSeedConversation, 'key' | 'subject'>, at: Date }

/** The messages of a thread with this status, without times. */
function storyOf(ctx: Context, status: InboxThreadStatus, answered: boolean): Array<Omit<Step, 'at'>> {
  if (status === 'open') {
    return answered
      ? [{ direction: 'in', part: 'opening' }, { direction: 'out', part: 'reply' }, { direction: 'in', part: 'followUp' }]
      : [{ direction: 'in', part: 'opening' }]
  }
  if (status === 'pending') return [{ direction: 'in', part: 'opening' }, { direction: 'out', part: 'reply' }]
  return ctx.rng.chance(0.6)
    ? [{ direction: 'in', part: 'opening' }, { direction: 'out', part: 'reply' }, { direction: 'in', part: 'followUp' }, { direction: 'out', part: 'closing' }]
    : [{ direction: 'in', part: 'opening' }, { direction: 'out', part: 'reply' }]
}

function planThreads(ctx: Context, settings: InboxSeedSettings, mailboxes: PlannedMailbox[], staff: UsersSeedPersona[], filler: UserRow[]): void {
  const total = ctx.count(settings.threads)
  const conversations = ctx.rng.shuffle(NEUTRAL_INBOX_CONVERSATIONS)
  const contacts = new Map<string, ContactRow>()
  const hiddenRole = settings.hiddenRole === undefined ? settings.staffRoles[0]! : settings.hiddenRole
  const hiddenBy = hiddenRole ? staff.find(persona => persona.roles.includes(hiddenRole)) : undefined
  // The first mailbox gets most threads, every mailbox at least one while they last.
  const weights = mailboxes.map((_, index) => [String(index), index === 0 ? 3 : 1] as const)

  for (let index = 0; index < total; index++) {
    const mailbox = index < mailboxes.length ? mailboxes[index]! : mailboxes[Number(ctx.rng.weighted(weights))]!
    const account = mailbox.accounts.length > 1 ? mailbox.accounts[Number(ctx.rng.weighted(mailbox.accounts.map((entry, at) => [String(at), entry.channel === 'email' ? 2 : 1] as const)))]! : mailbox.accounts[0]!
    const channel = account.channel
    const conversation = conversations[index % conversations.length]!
    const locale = ctx.rng.pick(ctx.locales)
    const status: InboxThreadStatus = staff.length ? ctx.rng.weighted({ open: 4, pending: 3, closed: 3 }) : 'open'
    const answered = status === 'open' && staff.length > 0 && ctx.rng.chance(0.5)
    const hidden = index === 1 && !!hiddenBy
    const assignee = hidden ? hiddenBy : staff.length && ctx.rng.chance(status === 'open' ? 0.5 : 0.9) ? ctx.rng.pick(staff) : undefined
    const author = assignee ?? (staff.length ? ctx.rng.pick(staff) : undefined)

    // Times: the first message some days back (the earlier the further the thread got), each next one later.
    const story = storyOf(ctx, status, answered)
    const steps: Step[] = []
    let at = new Date(ctx.at(-(story.length > 1 ? ctx.rng.int(3, status === 'closed' ? 45 : 20) : ctx.rng.int(1, 10))).getTime() + ctx.rng.int(0, 12 * 60) * MINUTE)
    for (const [position, step] of story.entries()) {
      if (position > 0) at = new Date(at.getTime() + ctx.rng.int(60, 20 * 60) * MINUTE + ctx.rng.int(0, 59_999))
      steps.push({ ...step, at })
      // An internal note after the first message, now and then.
      if (position === 0 && author && ctx.rng.chance(0.35)) {
        at = new Date(at.getTime() + ctx.rng.int(5, 90) * MINUTE + ctx.rng.int(0, 59_999))
        steps.push({ direction: 'note', part: 'note', at })
      }
    }
    // Never later than a few minutes before `now`.
    const overshoot = steps.at(-1)!.at.getTime() - (ctx.now.getTime() - 5 * MINUTE)
    if (overshoot > 0) for (const step of steps) step.at = new Date(step.at.getTime() - overshoot)
    const first = steps[0]!.at

    const contact = contactFor(ctx, contacts, channel, locale, filler, first)
    const names = { name: firstName(contact.name), staff: firstName(author?.user.name) }
    const threadId = ctx.id('ibt')
    const messages = steps.map(step => ctx.row(schema.inboxMessages, {
      id: ctx.id('ibm'),
      threadId,
      direction: step.direction,
      authorId: step.direction === 'in' ? null : author!.user.id,
      body: say(conversation[step.part], locale, names),
      attachments: [],
      cc: null,
      channelAccountId: step.direction === 'note' ? null : account.id,
      externalId: null,
      contactId: step.direction === 'in' ? contact.id : null,
      // Email is verified by the provider; a form message only when a signed-in user sent it.
      authenticated: step.direction === 'in' && (channel === 'email' || contact.userId !== null),
      createdAtMs: step.at.getTime(),
      createdAt: step.at,
    }))
    const last = messages.filter(message => message.direction !== 'note').at(-1)!

    // The audit trail staff left: assigned, viewed before each reply, replied, noted, the status and hiding.
    const audit = (action: InboxAuditAction, when: Date, actor: UsersSeedPersona | undefined, data: Record<string, unknown> | null) => {
      ctx.row(schema.inboxAudit, { id: ctx.id('iba'), threadId, mailboxId: mailbox.id, contactId: null, actorId: actor?.user.id ?? null, action, data, createdAt: when })
    }
    const lead = staff[0]
    let updatedAt = steps.at(-1)!.at
    if (assignee) audit('assigned', new Date(Math.min(first.getTime() + ctx.rng.int(10, 120) * MINUTE, steps.at(-1)!.at.getTime())), lead, { from: null, to: assignee.user.id })
    if (hidden) audit('hidden', new Date(first.getTime() + 2 * MINUTE), hiddenBy, { from: null, to: hiddenRole })
    for (const [position, message] of messages.entries()) {
      const when = steps[position]!.at
      if (message.direction === 'out') {
        audit('viewed', new Date(when.getTime() - ctx.rng.int(2, 30) * MINUTE), author, null)
        audit('replied', when, author, { messageId: message.id })
      }
      if (message.direction === 'note') audit('noted', when, author, { messageId: message.id })
    }
    if (status !== 'open') {
      const when = status === 'pending' ? new Date(last.createdAt!.getTime() + 1000) : new Date(Math.min(last.createdAt!.getTime() + ctx.rng.int(1, 4) * MINUTE, ctx.now.getTime() - MINUTE))
      audit('status', when, author, { from: 'open', to: status })
      updatedAt = when > updatedAt ? when : updatedAt
    }

    ctx.row(schema.inboxThreads, {
      id: threadId,
      mailboxId: mailbox.id,
      contactId: contact.id,
      channelAccountId: account.id,
      channel,
      subject: inboxCleanSubject(say(conversation.subject, locale, names)),
      status,
      assigneeId: assignee?.user.id ?? null,
      hiddenBelow: hidden ? hiddenRole : null,
      preview: inboxPreview(last.body),
      lastMessageAt: last.createdAt!,
      anonymisedAt: null,
      createdAt: first,
      updatedAt,
    })
  }
}

/**
 * The person who wrote: now and then a seeded user (on the contact form signed in, so linked to their account), else
 * someone new in the thread's language. A person writing twice on one channel is one contact, created at their first
 * message.
 */
function contactFor(ctx: Context, contacts: Map<string, ContactRow>, channel: 'email' | 'form', locale: string, filler: UserRow[], at: Date): ContactRow {
  const user = filler.length && ctx.rng.chance(0.3) ? ctx.rng.pick(filler) : undefined
  const faker = locale === 'da' ? ctx.faker.da : ctx.faker.en
  const name = user?.name ?? faker.person.fullName()
  const email = (user?.email ?? ctx.email(name)).toLowerCase()
  const known = contacts.get(`${channel}:${email}`)
  if (known) {
    if ((known.createdAt as Date) > at) known.createdAt = at
    return known
  }
  const phone = user ? user.phone ?? null : channel === 'form' && ctx.config.phone && ctx.rng.chance(0.5) ? ctx.phone() : null
  const contact = ctx.row(schema.inboxContacts, {
    id: ctx.id('icn'),
    channel,
    externalId: email,
    name,
    email,
    phone,
    userId: user && channel === 'form' ? user.id as number : null,
    erasedAt: null,
    createdAt: at,
  })
  contacts.set(`${channel}:${email}`, contact)
  return contact
}
