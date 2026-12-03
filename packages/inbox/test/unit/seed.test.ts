import { beforeEach, describe, expect, it, vi } from 'vitest'
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { z } from 'zod'
import { createGrantRegistry, defineGrantKind, publicGrantSchema, signedInGrantSchema } from '@frigear-nu/auth/grants'
import type { Grant, GrantKindDefinition } from '@frigear-nu/auth/grants'
import { defineSeed } from '@frigear-nu/module-kit/seed'
import type { SeedConfig, SeedDefinition } from '@frigear-nu/module-kit/seed'
import { planSeed } from '@frigear-nu/module-kit/seed/testing'
import type { UsersSeedPersona, UsersSeedServices } from '@frigear-nu/users'
import * as inboxSchema from '../../src/runtime/server/db/schema.sqlite'
import { inboxMailboxGrantIssues } from '../../src/runtime/utils/mailbox-grants'
import { seedInboxMailboxKey } from '../../src/runtime/seed'

const users = sqliteTable('users', {
  id: integer().primaryKey({ autoIncrement: true }),
  email: text().notNull().unique(),
  name: text().notNull(),
  phone: text(),
  createdAt: integer({ mode: 'timestamp' }).notNull(),
})
// The columns of `@frigear-nu/teams` the inbox seed reads (inbox does not import teams).
const teams = sqliteTable('teams', {
  id: text().primaryKey(),
  name: text({ mode: 'json' }).notNull(),
})
vi.mock('@nuxthub/db', () => ({ db: {}, schema: { ...inboxSchema, users, teams } }))

const kind = <G extends Grant>(name: string, schema: z.ZodType<G>) =>
  defineGrantKind<G>(name, { schema, matches: () => false, members: () => [] }) as unknown as GrantKindDefinition
const roleKind = kind('role', z.strictObject({ kind: z.literal('role'), role: z.string().min(1) }))
const baseKinds = [kind('public', publicGrantSchema), kind('signed-in', signedInGrantSchema)]

// The app's grant kinds (auth's `grantsRegistry`).
let grantKinds: GrantKindDefinition[] = [...baseKinds, roleKind]
vi.stubGlobal('grantsRegistry', () => createGrantRegistry(grantKinds))

const { default: inboxSeed } = await import('../../src/runtime/server/seed')
const { inboxPreview } = await import('../../src/runtime/server/utils/inbox-ingest')
const { inboxMailboxes, inboxChannelAccounts, inboxContacts, inboxThreads, inboxMessages, inboxAudit } = inboxSchema

/** A stand-in for the users seed with its `ctx.services.users` contract: the personas, then 40 filler people. */
const usersSeed = defineSeed({
  name: 'users',
  tables: [users],
  services: (): UsersSeedServices => {
    const personas: UsersSeedPersona[] = []
    return {
      personas: () => [...personas],
      persona: key => personas.find(persona => persona.key === key)!,
      addPersona: persona => void personas.push(persona),
    }
  },
  plan(ctx) {
    for (const persona of ctx.config.personas ?? []) {
      const user = { id: ctx.userId(), email: ctx.email(persona.key), name: `Demo ${persona.key}`, createdAt: ctx.at('-120d') }
      ctx.row(users, user)
      ctx.services.users.addPersona({ key: persona.key, roles: persona.roles ?? [], config: persona, user })
    }
    for (let index = 0; index < 40; index++) {
      ctx.row(users, { id: ctx.userId(), email: ctx.email(`filler ${index}`), name: `Filler ${index}`, phone: index % 2 ? null : ctx.phone(), createdAt: ctx.at('-60d') })
    }
  },
}) as SeedDefinition

/** A stand-in for the teams seed: two neutral teams. */
const teamsSeed = defineSeed({
  name: 'teams',
  tables: [teams],
  plan(ctx) {
    for (const index of [1, 2]) ctx.row(teams, { id: ctx.id('tem'), name: { da: `Hold ${index}`, en: `Team ${index}` } })
  },
}) as SeedDefinition

const now = '2027-03-01T00:00:00.000Z'
const personas = [{ key: 'admin', roles: ['admin'] }, { key: 'coordinator', roles: ['coordinator'] }, { key: 'member' }]
const phone = { prefix: '+45', undialable: '0' }

const plan = (config: SeedConfig = {}, options: { size?: 'small' | 'demo', withTeams?: boolean } = {}) => planSeed({
  seeds: [inboxSeed as SeedDefinition, usersSeed, ...(options.withTeams === false ? [] : [teamsSeed])],
  config: { locales: ['da', 'en'], personas, phone, ...config },
  now,
  size: options.size,
})

type MessageRow = typeof inboxMessages.$inferInsert

describe('inbox seed', () => {
  beforeEach(() => {
    grantKinds = [...baseKinds, roleKind]
  })

  it('writes the neutral mailboxes with grants that pass inbox\'s own rules, and a team mailbox', async () => {
    const result = await plan()
    const mailboxes = result.rows(inboxMailboxes)
    expect(mailboxes.map(row => row.key)).toEqual(['demo-support', 'demo-general', 'demo-team'])
    expect(mailboxes.map(row => seedInboxMailboxKey(row.key))).toEqual(['support', 'general', 'team'])
    const registry = createGrantRegistry(grantKinds)
    for (const row of mailboxes) {
      expect(row.id).toMatch(/^ibx_seed_/)
      expect(inboxMailboxGrantIssues(registry, row.ownerType, row.grants as Grant[])).toEqual([])
    }
    expect(mailboxes[0]).toMatchObject({ ownerType: 'platform', ownerId: null, grants: [{ kind: 'role', role: 'admin' }], name: { da: 'Support', en: 'Support' } })
    const team = result.rows(teams)[0]!
    expect(mailboxes[2]).toMatchObject({ ownerType: 'team', ownerId: team.id, grants: [], name: team.name })

    const accounts = result.rows(inboxChannelAccounts)
    expect(accounts.map(row => [row.channel, row.address])).toEqual([
      ['email', 'demo.support@example.test'],
      ['form', 'demo-contact-support'],
      ['email', 'demo.general@example.test'],
      ['email', 'demo.team@example.test'],
    ])
    expect(accounts.every(row => row.enabled && row.secretRef === null)).toBe(true)
  })

  it('leaves out the neutral mailboxes when the app has no role grants, keeping the team one', async () => {
    grantKinds = [...baseKinds]
    const result = await plan()
    expect(result.rows(inboxMailboxes).map(row => row.key)).toEqual(['demo-team'])
    const without = await plan({}, { withTeams: false })
    expect(without.rows(inboxMailboxes)).toEqual([])
    expect(without.rows(inboxThreads)).toEqual([])
  })

  it('takes the app\'s mailboxes and refuses grants inbox refuses', async () => {
    const result = await plan({ modules: { inbox: { teamMailbox: false, mailboxes: [{ key: 'help', name: 'Help', grants: ['role:coordinator'], channels: ['form', 'email'], form: 'Contact-Us' }] } } })
    expect(result.rows(inboxMailboxes)).toEqual([expect.objectContaining({ key: 'demo-help', name: 'Help', grants: [{ kind: 'role', role: 'coordinator' }] })])
    expect(result.rows(inboxChannelAccounts).map(row => row.address)).toEqual(['contact-us', 'demo.help@example.test'])

    await expect(plan({ modules: { inbox: { mailboxes: [{ key: 'open', name: 'Open', grants: [{ kind: 'public' }] }] } } })).rejects.toThrow(/cannot be public/)
    await expect(plan({ modules: { inbox: { mailboxes: [{ key: 'all', name: 'All', grants: [{ kind: 'signed-in' }] }] } } })).rejects.toThrow(/signed-in/)
    await expect(plan({ modules: { inbox: { mailboxes: [{ key: 'odd', name: 'Odd', grants: [{ kind: 'team' }] }] } } })).rejects.toThrow(/Unknown grant kind/)
  })

  it('orders messages in milliseconds and derives lastMessageAt and preview from the last message that is not a note', async () => {
    const result = await plan({}, { size: 'demo' })
    const threads = result.rows(inboxThreads)
    expect(threads).toHaveLength(30)
    const messages = result.rows(inboxMessages)
    const byThread = new Map<string, MessageRow[]>()
    for (const message of messages) byThread.set(message.threadId, [...byThread.get(message.threadId) ?? [], message])
    const nowMs = new Date(now).getTime()
    for (const thread of threads) {
      const list = byThread.get(thread.id)!
      expect(list.length).toBeGreaterThan(0)
      expect(list[0]!.direction).toBe('in')
      for (const [index, message] of list.entries()) {
        expect(message.createdAtMs).toBe((message.createdAt as Date).getTime())
        expect(message.createdAtMs).toBeGreaterThan(1e12)
        expect(message.createdAtMs).toBeLessThan(nowMs)
        if (index > 0) expect(message.createdAtMs).toBeGreaterThan(list[index - 1]!.createdAtMs!)
      }
      const last = list.filter(message => message.direction !== 'note').at(-1)!
      expect((thread.lastMessageAt as Date).getTime()).toBe(last.createdAtMs)
      expect(thread.preview).toBe(inboxPreview(last.body))
      expect((thread.createdAt as Date).getTime()).toBe(list[0]!.createdAtMs)
      // The status follows the story: an open thread waits for staff, a pending one for the person.
      if (thread.status === 'open') expect(last.direction).toBe('in')
      if (thread.status === 'pending') expect(last.direction).toBe('out')
    }
    expect(new Set(threads.map(thread => thread.status))).toEqual(new Set(['open', 'pending', 'closed']))
    expect(messages.some(message => message.direction === 'note')).toBe(true)
    expect(messages.every(message => message.externalId === null)).toBe(true)
    expect(messages.filter(message => message.direction === 'note').every(message => message.channelAccountId === null)).toBe(true)
  })

  it('writes in the person\'s language, Danish or English, and names no one but the people in it', async () => {
    const result = await plan({}, { size: 'demo' })
    const subjects = result.rows(inboxThreads).map(thread => thread.subject)
    expect(subjects).toEqual(expect.arrayContaining([expect.stringMatching(/Spørgsmål|Jeg|Nye|Hvornår|Kan|Glemt|Mad|Tilgængelighed|Mine|Ros/)]))
    expect(subjects).toEqual(expect.arrayContaining([expect.stringMatching(/Question|cannot|New|When|Can|Left|Food|Accessibility|My|Praise|have/)]))
    expect(result.rows(inboxMessages).every(message => !/\{name\}|\{staff\}/.test(message.body))).toBe(true)
  })

  it('gives contacts reserved emails and undialable numbers, and links form contacts to seeded users', async () => {
    const result = await plan({}, { size: 'demo' })
    const contacts = result.rows(inboxContacts)
    for (const contact of contacts) {
      expect(contact.email).toMatch(/@example\.test$/)
      expect(contact.externalId).toBe(contact.email)
      if (contact.phone) expect(contact.phone).toMatch(/^\+45 0\d/)
      if (contact.userId !== null) expect(contact.channel).toBe('form')
    }
    // One contact per channel and address.
    expect(new Set(contacts.map(contact => `${contact.channel}:${contact.externalId}`)).size).toBe(contacts.length)
    const threads = result.rows(inboxThreads)
    for (const thread of threads) {
      const contact = contacts.find(row => row.id === thread.contactId)!
      expect(contact.channel).toBe(thread.channel)
      expect((contact.createdAt as Date).getTime()).toBeLessThanOrEqual((thread.createdAt as Date).getTime())
    }
  })

  it('assigns, answers and hides only with staff personas, and records it in the audit log', async () => {
    const result = await plan({}, { size: 'demo' })
    const staffIds = new Set(result.rows(users).filter(user => ['Demo admin', 'Demo coordinator'].includes(user.name)).map(user => user.id))
    const threads = result.rows(inboxThreads)
    expect(threads.filter(thread => thread.hiddenBelow)).toEqual([expect.objectContaining({ hiddenBelow: 'admin' })])
    for (const thread of threads) if (thread.assigneeId !== null) expect(staffIds.has(thread.assigneeId!)).toBe(true)
    for (const message of result.rows(inboxMessages)) if (message.direction !== 'in') expect(staffIds.has(message.authorId!)).toBe(true)
    const audit = result.rows(inboxAudit)
    const actions = new Set(audit.map(row => row.action))
    expect(actions).toEqual(new Set(['assigned', 'hidden', 'viewed', 'replied', 'noted', 'status']))
    const replies = result.rows(inboxMessages).filter(message => message.direction === 'out')
    expect(audit.filter(row => row.action === 'replied').map(row => (row.data as { messageId: string }).messageId).sort()).toEqual(replies.map(message => message.id).sort())
    expect(audit.every(row => (row.createdAt as Date).getTime() < new Date(now).getTime())).toBe(true)

    // Without staff, every thread is an unanswered question.
    const alone = await plan({ personas: [{ key: 'member' }] })
    expect(alone.rows(inboxThreads).every(thread => thread.status === 'open' && thread.assigneeId === null && thread.hiddenBelow === null)).toBe(true)
    expect(alone.rows(inboxMessages).every(message => message.direction === 'in')).toBe(true)
  })

  it('counts threads by size and plans the same rows for the same seed', async () => {
    expect((await plan()).rows(inboxThreads)).toHaveLength(8)
    expect((await plan({ modules: { inbox: { threads: { small: 3, demo: 3 } } } })).rows(inboxThreads)).toHaveLength(3)
    const [a, b] = [await plan(), await plan()]
    expect(a.rows(inboxMessages)).toEqual(b.rows(inboxMessages))
  })
})
