import { beforeEach, describe, expect, it, vi } from 'vitest'
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { defineSeed } from '@frigear-nu/module-kit/seed'
import type { SeedConfig, SeedDefinition } from '@frigear-nu/module-kit/seed'
import { planSeed } from '@frigear-nu/module-kit/seed/testing'
import { formsSeedServices } from '@frigear-nu/forms/seed'
import { buildFormSchema } from '@frigear-nu/forms/utils'
import type { FormDefinition } from '@frigear-nu/forms/utils'
import { seedOperationStatus } from '@frigear-nu/operations/seed'
import { mergeTeamLadders } from '@frigear-nu/teams/utils'
import type { UsersSeedPersona, UsersSeedServices } from '@frigear-nu/users'
import * as crewSchema from '../../src/runtime/server/db/schema.sqlite'
import { teamStatusOf } from '../../src/runtime/utils/status'
import { isDecidedCrewRow, seedCrewFormSlug } from '../../src/runtime/seed'
import type { CrewStatus } from '../../src/types'

// The tables the crew seed reads and writes, as the app's merged schema has them. `team_members` carries the teams
// columns and crew's extension; forms, operations and users only the columns the seeds touch.
const users = sqliteTable('users', {
  id: integer().primaryKey({ autoIncrement: true }),
  email: text().notNull().unique(),
  name: text().notNull(),
  phone: text(),
  locale: text(),
  createdAt: integer({ mode: 'timestamp' }).notNull(),
})
const operations = sqliteTable('operations', {
  id: text().primaryKey(),
  slug: text().notNull().unique(),
  name: text({ mode: 'json' }).notNull(),
  status: text().notNull(),
  startsAt: integer({ mode: 'timestamp' }).notNull(),
  endsAt: integer({ mode: 'timestamp' }),
})
const teams = sqliteTable('teams', {
  id: text().primaryKey(),
  ownerType: text().notNull(),
  ownerId: text(),
  kind: text().notNull(),
  name: text({ mode: 'json' }).notNull(),
  slug: text(),
  formRef: text(),
  createdAt: integer({ mode: 'timestamp' }).notNull(),
})
const teamMembers = sqliteTable('team_members', {
  id: text().primaryKey(),
  teamId: text().notNull(),
  userId: integer().notNull(),
  role: text().notNull(),
  status: text(),
  addedBy: integer(),
  createdAt: integer({ mode: 'timestamp' }).notNull(),
  crewStatus: text(),
  appliedAt: integer({ mode: 'timestamp' }),
  decidedAt: integer({ mode: 'timestamp' }),
  decidedBy: integer(),
  submissionId: text(),
  waitlistPosition: integer(),
  waitlistReason: text(),
  locale: text(),
}, t => [uniqueIndex('team_member_unique').on(t.teamId, t.userId), index('team_member_submission_idx').on(t.submissionId)])
const projects = sqliteTable('projects', { id: text().primaryKey(), ownerId: text() })
const projectMembers = sqliteTable('project_members', { id: text().primaryKey(), projectId: text().notNull(), userId: integer().notNull() })
const forms = sqliteTable('forms', {
  id: text().primaryKey(),
  slug: text().notNull().unique(),
  name: text().notNull(),
  status: text().notNull(),
  definition: text({ mode: 'json' }).$type<FormDefinition>().notNull(),
  version: integer().notNull(),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
})
const formSubmissions = sqliteTable('form_submissions', {
  id: text().primaryKey(),
  formId: text().notNull(),
  formSlug: text().notNull(),
  formVersion: integer().notNull(),
  definitionSnapshot: text({ mode: 'json' }).$type<FormDefinition>().notNull(),
  answers: text({ mode: 'json' }).$type<Record<string, unknown>>().notNull(),
  userId: integer(),
  locale: text().notNull(),
  deliveryStatus: text().notNull(),
  deliveryError: text(),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
})
const formSubmissionFiles = sqliteTable('form_submission_files', { id: text().primaryKey(), submissionId: text().notNull() })
const formAccessTokens = sqliteTable('form_access_tokens', { id: text().primaryKey(), formId: text().notNull() })
const formAccess = sqliteTable('form_access', { formId: text().primaryKey() })
const formSecrets = sqliteTable('form_secrets', { formId: text().primaryKey() })
const { crewSettings, crewInvites } = crewSchema

vi.mock('@nuxthub/db', () => ({
  schema: { ...crewSchema, users, operations, teams, teamMembers, projects, projectMembers, forms, formSubmissions, formSubmissionFiles, formAccessTokens, formAccess, formSecrets },
}))
vi.stubGlobal('useRuntimeConfig', () => ({ crew: { phoneField: 'phone' } }))

const { default: crewSeed } = await import('../../src/runtime/server/seed')
const { teamsSeedServices } = await import('@frigear-nu/teams/seed')

const BAR = {
  roles: [
    { key: 'volunteer', label: 'Volunteer' },
    { key: 'bartender', label: 'Bartender' },
    { key: 'lead', label: 'Lead' },
  ],
  leadFrom: 'lead',
}
const ladders = mergeTeamLadders({ bar: BAR })

/** A stand-in for the users seed: the personas, then 40 filler people (most with a phone number in the app's range). */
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
      const user = { id: ctx.userId(), email: ctx.email(persona.key), name: persona.key, createdAt: ctx.at('-90d') }
      ctx.row(users, user)
      ctx.services.users.addPersona({ key: persona.key, roles: persona.roles ?? [], config: persona, user })
    }
    for (let index = 0; index < 40; index++) {
      const name = `Filler ${index}`
      ctx.row(users, { id: ctx.userId(), email: ctx.email(name), name, phone: ctx.config.phone && index % 4 ? ctx.phone() : null, createdAt: ctx.at('-60d') })
    }
  },
}) as SeedDefinition

/** A stand-in for the operations seed: one that ended, one running and one later. */
const operationsSeed = defineSeed({
  name: 'operations',
  tables: [operations],
  plan(ctx) {
    for (const [key, startsIn] of [['past', '-40d'], ['running', '-2d'], ['later', '+2mo']] as const) {
      const startsAt = ctx.at(startsIn)
      const endsAt = ctx.at('+5d', startsAt)
      ctx.row(operations, { id: ctx.id('opr'), slug: `demo-${key}`, name: ctx.t({ da: `Drift ${key}`, en: `Operation ${key}` }), status: seedOperationStatus(startsAt, endsAt, ctx.now), startsAt, endsAt })
    }
  },
}) as SeedDefinition

/**
 * A stand-in for the teams seed with its `ctx.services.teams` contract: two `bar` teams per operation, eight filler
 * members each (one lead), nobody on two teams of an operation, and the `crew` persona on the first team.
 */
const teamsSeed = defineSeed({
  name: 'teams',
  dependsOn: ['users', 'operations'],
  tables: [teams, teamMembers, projects, projectMembers],
  services: () => ({ ...teamsSeedServices(ladders) }),
  plan(ctx) {
    const personas = ctx.services.users.personas()
    const filler = ctx.refs(users).all().map(user => user.id!).filter(id => !personas.some(persona => persona.user.id === id))
    for (const operation of ctx.refs(operations).all()) {
      const operationKey = operation.slug.slice('demo-'.length)
      const pool = ctx.rng.shuffle(filler)
      const created = ctx.at('-30d', new Date(Math.min(operation.startsAt.getTime(), ctx.now.getTime())))
      for (const key of ['bar-1', 'bar-2']) {
        const id = ctx.id('tem')
        ctx.row(teams, { id, ownerType: 'operation', ownerId: operation.id, kind: 'bar', name: key, slug: `demo-${operationKey}-${key}`, formRef: null, createdAt: created })
        ctx.services.teams.addTeam({ id, key, kind: 'bar', slug: `demo-${operationKey}-${key}`, ownerType: 'operation', ownerId: operation.id, operationKey })
        const add = (userId: number, role: string) => ctx.row(teamMembers, { id: ctx.id('tmm'), teamId: id, userId, role, status: null, addedBy: 900_000_000, createdAt: ctx.at(ctx.rng.int(0, 20), created) })
        if (key === 'bar-1') add(ctx.services.users.persona('crew').user.id, 'bartender')
        pool.splice(0, 8).forEach((userId, index) => add(userId, index ? ctx.rng.pick(['volunteer', 'bartender']) : 'lead'))
      }
    }
  },
}) as SeedDefinition

/** A stand-in for the forms seed: no rows, only `ctx.services.forms`. */
const formsSeed = defineSeed({ name: 'forms', tables: [], services: () => ({ ...formsSeedServices() }), plan() {} }) as SeedDefinition

const personas = [{ key: 'admin', roles: ['admin'] }, { key: 'crew', roles: ['crew'] }]
const now = '2027-03-01T00:00:00.000Z'

const plan = (config: SeedConfig = {}, size: 'small' | 'demo' = 'small') => planSeed({
  seeds: [crewSeed as SeedDefinition, teamsSeed, usersSeed, operationsSeed, formsSeed],
  config: { locales: ['da', 'en'], personas, phone: { prefix: '+45', undialable: '0' }, ...config },
  now,
  size,
})

type MemberRow = typeof teamMembers.$inferInsert

describe('crew seed', () => {
  beforeEach(() => {
    vi.stubGlobal('useRuntimeConfig', () => ({ crew: { phoneField: 'phone' } }))
  })

  it('gives every operation its own crew form and settings, recruiting with the neutral sample form', async () => {
    const result = await plan()
    const operationRows = result.rows(operations)
    const formRows = result.rows(forms)
    const settings = result.rows(crewSettings)
    expect(formRows.map(form => form.slug)).toEqual(['past', 'running', 'later'].map(seedCrewFormSlug))
    expect(settings).toHaveLength(3)
    for (const row of settings) {
      const operation = operationRows.find(candidate => candidate.id === row.operationId)!
      const form = formRows.find(candidate => candidate.id === row.formId)!
      expect(form.slug).toBe(seedCrewFormSlug(operation.slug.slice('demo-'.length)))
      expect(form.status).toBe('published')
      expect(form.definition.access?.auth).toBe('user')
      expect(form.definition.storage).toBe('db')
      // Applications land in the operation's first team, which offers the form on its public page.
      const first = result.rows(teams).find(team => team.ownerId === operation.id)!
      expect(row.defaultTeamId).toBe(first.id)
      expect(first.formRef).toBe(form.id)
    }
    expect(new Set(settings.map(row => row.formId)).size).toBe(3)
  })

  it('decorates every membership as an application with a delivered submission, by crew\'s own rules', async () => {
    const result = await plan({}, 'demo')
    const members = result.rows(teamMembers) as MemberRow[]
    const submissions = result.rows(formSubmissions)
    const teamRows = result.rows(teams)
    const settings = result.rows(crewSettings)
    const lowest = BAR.roles[0]!.key
    expect(members.length).toBeGreaterThan(0)
    for (const member of members) {
      const status = member.crewStatus as CrewStatus
      expect(status).toBeTruthy()
      expect(member.status).toBe(teamStatusOf(status))
      expect(member.appliedAt).toEqual(member.createdAt)
      expect(member.addedBy).toBeNull()
      if (status !== 'approved') expect(member.role).toBe(lowest)
      const decided = isDecidedCrewRow(status, member.waitlistReason ?? null)
      expect(!!member.decidedAt).toBe(decided)
      expect(member.decidedBy ?? null).toBe(decided ? 900_000_000 : null)
      if (status === 'waitlisted') expect(['capacity', 'manual']).toContain(member.waitlistReason)
      else expect([member.waitlistPosition, member.waitlistReason]).toEqual([null, null])

      // The submission is the one crew's `forms:submitted` hook would have linked: the person's, on the operation's form.
      const submission = submissions.find(row => row.id === member.submissionId)!
      const team = teamRows.find(row => row.id === member.teamId)!
      expect(submission.formId).toBe(settings.find(row => row.operationId === team.ownerId)!.formId)
      expect(submission.userId).toBe(member.userId)
      expect(submission.deliveryStatus).toBe('delivered')
      expect(submission.locale).toBe(member.locale)
      expect(submission.createdAt).toEqual(member.appliedAt)
      const definition = submission.definitionSnapshot
      expect(buildFormSchema(definition, submission.answers, { locale: submission.locale, skipCaptcha: true }).safeParse(submission.answers).success).toBe(true)
      const user = result.rows(users).find(row => row.id === member.userId)!
      expect(submission.answers).toMatchObject({ name: user.name, email: user.email, ...(user.phone ? { phone: user.phone } : {}) })
    }
    expect(submissions).toHaveLength(members.length)

    // Approved far more often than any other status.
    const counts = Object.fromEntries(['approved', 'applied', 'waitlisted', 'rejected', 'withdrawn'].map(status => [status, members.filter(member => member.crewStatus === status).length]))
    expect(counts.approved).toBeGreaterThan(2 * Math.max(counts.applied!, counts.waitlisted!, counts.rejected!, counts.withdrawn!))
  })

  it('approves personas and leads, decides everybody on an ended operation and numbers the waiting list from 1', async () => {
    const result = await plan({}, 'demo')
    const members = result.rows(teamMembers) as MemberRow[]
    const teamRows = result.rows(teams)
    const crew = result.rows(users).find(user => user.email === 'crew@example.test')!
    expect(members.filter(member => member.userId === crew.id).every(member => member.crewStatus === 'approved')).toBe(true)
    expect(members.filter(member => member.role === 'lead').every(member => member.crewStatus === 'approved')).toBe(true)

    for (const operation of result.rows(operations)) {
      const ofOperation = members.filter(member => teamRows.find(team => team.id === member.teamId)!.ownerId === operation.id)
      if (operation.status === 'wrapped_up') {
        expect(ofOperation.some(member => member.crewStatus === 'applied' || member.crewStatus === 'waitlisted')).toBe(false)
      }
      const positions = ofOperation.filter(member => member.crewStatus === 'waitlisted').map(member => member.waitlistPosition).sort()
      expect(positions).toEqual(positions.map((_, index) => index + 1))
      const settings = result.rows(crewSettings).find(row => row.operationId === operation.id)!
      // A crew that waitlists for capacity is full.
      if (ofOperation.some(member => member.waitlistReason === 'capacity')) {
        expect(settings.capacity).toBe(ofOperation.filter(member => member.crewStatus === 'approved').length)
      }
    }
  })

  it('makes invite links only for operations that have not ended', async () => {
    const result = await plan({}, 'demo')
    const invites = result.rows(crewInvites)
    const ended = result.rows(operations).filter(operation => operation.status === 'wrapped_up').map(operation => operation.id)
    expect(invites).toHaveLength(2 * 3)
    expect(invites.some(invite => ended.includes(invite.operationId))).toBe(false)
    const at = new Date(now).getTime()
    expect(invites.filter(invite => invite.revokedAt)).toHaveLength(2)
    expect(invites.filter(invite => !invite.revokedAt && invite.expiresAt!.getTime() < at)).toHaveLength(2)
    for (const invite of invites) {
      expect(BAR.roles.map(role => role.key)).toContain(invite.role)
      expect(invite.uses).toBeLessThanOrEqual(invite.maxUses!)
    }
  })

  it('takes the app\'s form, and refuses one that does not ask for a signed-in user', async () => {
    const form = {
      mode: 'single',
      storage: 'db',
      access: { auth: 'user' },
      steps: [{ id: 'main', fields: [{ key: 'email', type: 'email', label: 'Email', required: true }, { key: 'motivation', type: 'textarea', label: 'Why?', required: true }] }],
    }
    const result = await plan({ modules: { crew: { form } } })
    for (const submission of result.rows(formSubmissions)) expect(Object.keys(submission.answers).sort()).toEqual(['email', 'motivation'])

    await expect(plan({ modules: { crew: { form: { ...form, access: { auth: 'none' } } } } })).rejects.toThrow(/signed-in user/)
    await expect(plan({ modules: { crew: { form: { ...form, storage: 'none' } } } })).rejects.toThrow(/store its submissions/)
  })
})
