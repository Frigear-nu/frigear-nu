// `@frigear-nu/inbox/seed`: the settings and pure helpers of the inbox seed (`runtime/server/seed.ts`), for the app's
// seed config (`modules.inbox`) and for later seeds that read the demo mailboxes. No database, no Nitro, no faker
// import. The package ships neutral fallback content only: generic questions that name no organisation or place.
import { z } from 'zod'
import type { Grant } from '@frigear-nu/auth/grants'
import { NEUTRAL_INBOX_CONVERSATIONS, NEUTRAL_INBOX_MAILBOXES } from './neutral'

export { NEUTRAL_INBOX_CONVERSATIONS, NEUTRAL_INBOX_MAILBOXES }
export type { InboxSeedConversation, InboxSeedText } from './neutral'

/** Every seeded mailbox key starts with this, like the seeded operation and team slugs. */
export const SEED_INBOX_KEY_PREFIX = 'demo-'

/** The key of a seeded mailbox: `demo-<key>`. Find its row with `ctx.refs(schema.inboxMailboxes).first({ key })`. */
export const seedInboxKey = (key: string): string => `${SEED_INBOX_KEY_PREFIX}${key}`

/** The key a seeded mailbox key (`demo-<key>`) was made from, or `undefined` for another key. */
export const seedInboxMailboxKey = (key: string): string | undefined =>
  key.startsWith(SEED_INBOX_KEY_PREFIX) ? key.slice(SEED_INBOX_KEY_PREFIX.length) : undefined

/** The form slug of a seeded mailbox's contact form account, unless the app names one: `demo-contact-<key>`. */
export const seedInboxFormSlug = (key: string): string => `${SEED_INBOX_KEY_PREFIX}contact-${key}`

const translated = z.union([z.string().trim().min(1), z.record(z.string(), z.string().trim().min(1))])
// Short enough that `demo-<key>` stays a valid mailbox key (at most 64 characters).
const key = z.string().regex(/^[a-z0-9][a-z0-9-]{0,57}$/, 'Use lowercase letters, numbers and dashes.')

/**
 * Who reads a seeded mailbox besides staff, as a grant list: each entry a grant object (`{ kind: 'team', ... }`) or the
 * shorthand `'role:<name>'`. Checked with inbox's own rules when the seed plans (`inboxMailboxGrantIssues`).
 */
export const inboxSeedGrantsSchema = z.array(z.union([
  z.string().regex(/^role:[^\s:]+$/, 'Use role:<name> or a grant object.'),
  z.looseObject({ kind: z.string().min(1) }),
]))

export type InboxSeedGrants = z.input<typeof inboxSeedGrantsSchema>

/** A grant list of the seed config as grants: `'role:<name>'` becomes `{ kind: 'role', role }`. */
export function inboxSeedGrants(value: InboxSeedGrants): Grant[] {
  return value.map(entry => typeof entry === 'string' ? { kind: 'role', role: entry.slice('role:'.length) } : { ...entry } as Grant)
}

/** One platform mailbox of the seed config. */
export const inboxSeedMailboxSchema = z.object({
  key,
  name: translated,
  /** Who reads it besides staff: required, a platform mailbox names its readers. */
  grants: inboxSeedGrantsSchema.min(1),
  retentionDays: z.number().int().min(1).max(36_500).optional(),
  /** The channels it is reached on, one enabled account each: `email` at `demo.<key>@<seed domain>`, `form` at `form`. */
  channels: z.array(z.enum(['email', 'form'])).min(1).default(['email']),
  /** The form slug of its `form` account. Default `demo-contact-<key>`. */
  form: z.string().trim().min(1).max(128).optional(),
})

export type InboxSeedMailbox = z.input<typeof inboxSeedMailboxSchema>

const counts = (small: number, demo: number) =>
  z.object({ small: z.number().int().min(0), demo: z.number().int().min(0) }).default({ small, demo })

/** `modules.inbox` of the app's seed config. Every key is optional. */
export const inboxSeedSettings = z.object({
  /** Personas holding one of these roles answer, write notes and are assigned. Default `['admin']`. */
  staffRoles: z.array(z.string().min(1)).min(1).default(['admin']),
  /** Who reads the neutral mailboxes besides staff. Default `['role:<first staff role>']`. */
  readers: inboxSeedGrantsSchema.min(1).optional(),
  /** The app's own platform mailboxes, instead of the neutral ones. */
  mailboxes: z.array(inboxSeedMailboxSchema).min(1).optional(),
  /** A mailbox owned by the first seeded team (its leads read it), when teams are seeded. Default `true`. */
  teamMailbox: z.boolean().default(true),
  /** Threads in all, spread over the mailboxes. */
  threads: counts(8, 30),
  /** The role one thread is hidden below (`hiddenBelow`); `null` hides none. Default: the first staff role. */
  hiddenRole: z.string().min(1).nullable().optional(),
})

export type InboxSeedSettings = z.output<typeof inboxSeedSettings>
