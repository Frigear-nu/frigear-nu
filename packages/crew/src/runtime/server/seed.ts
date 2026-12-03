import { schema } from '@nuxthub/db'
import { and, not } from 'drizzle-orm'
import { defineSeed, matchSeedRows } from '@frigear-nu/module-kit/seed'
import type { SeedContext } from '@frigear-nu/module-kit/seed'
import { seedFormsCleanup } from '@frigear-nu/forms/seed'
import type { FormDefinition } from '@frigear-nu/forms/utils'
import { seedOperationKey } from '@frigear-nu/operations/seed'
import type {} from '@frigear-nu/teams/seed'
import type {} from '@frigear-nu/users'
import type { CrewRuntimeConfig, CrewStatus, Translated } from '../../types'
import { CREW_INVITE_DEFAULT_DAYS } from '../utils/links'
import { teamStatusOf } from '../utils/status'
import { crewSeedServices, crewSeedSettings, isDecidedCrewRow, seedCrewFormSlug, seedCrewStatusWeights } from '../seed'
import type { CrewSeedSettings } from '../seed'

/**
 * The crew of every seeded operation: an application form (the app's `modules.crew.form`, else the neutral sample form
 * of `@frigear-nu/forms`), the crew settings that recruit with it, and an application for every member the teams seed
 * put on the operation's teams. Applications are crew columns on `team_members` (`ctx.decorate`, written in the teams
 * step) and a `form_submissions` row each, the shape crew's `forms:submitted` hook stores. Operations that have not
 * ended get a few invite links too.
 */
export default defineSeed({
  name: 'crew',
  dependsOn: ['users', 'operations', 'teams', 'forms'],
  tables: [schema.forms, schema.formSubmissions, schema.crewSettings, schema.crewInvites],
  settings: crewSeedSettings,
  services: () => ({ ...crewSeedServices() }),
  cleanup: {
    // Rows the app made on demo forms (real applications, tokens) and invites staff made on demo operations.
    also: [
      ...seedFormsCleanup(schema),
      matchSeedRows(schema.crewInvites, (t, seed) => and(seed.marked(t.operationId), not(seed.marked(t.id)))!),
    ],
  },
  plan(ctx, settings) {
    const definition = crewFormDefinition(ctx, settings)
    const people = planPeople(ctx)
    const decorations = new Map<string, Record<string, unknown>>()
    const formRefs = new Map<string, string>()
    for (const operation of seededOperations(ctx)) planOperation(ctx, settings, { operation, definition, people, decorations, formRefs })
    ctx.decorate(schema.teamMembers, row => decorations.get(row.id as string))
    ctx.decorate(schema.teams, row => formRefs.has(row.id as string) ? { formRef: formRefs.get(row.id as string)! } : undefined)
  },
  validate(plan) {
    const errors: string[] = []
    const teamOwner = new Map(plan.rows(schema.teams).map(team => [team.id as string, team.ownerId ?? null]))
    const submissions = new Map(plan.rows(schema.formSubmissions).map(row => [row.id as string, row]))
    const forms = new Map(plan.rows(schema.forms).map(row => [row.id as string, row]))
    const formOf = new Map<string, string | null>()
    const usedForms = new Set<string>()
    for (const settings of plan.rows(schema.crewSettings)) {
      formOf.set(settings.operationId, settings.formId ?? null)
      if (!settings.formId) continue
      if (usedForms.has(settings.formId)) errors.push(`crew_settings ${settings.operationId}: the form ${settings.formId} recruits for another operation too.`)
      usedForms.add(settings.formId)
      const form = forms.get(settings.formId)
      if (!form) errors.push(`crew_settings ${settings.operationId}: the form ${settings.formId} is not seeded.`)
      else if ((form.definition.access?.auth ?? 'none') !== 'user' || form.definition.storage !== 'db') {
        errors.push(`crew_settings ${settings.operationId}: the form must ask for a signed-in user and store its submissions.`)
      }
    }
    const positions = new Map<string, number[]>()
    for (const row of plan.rows(schema.teamMembers)) {
      const status = row.crewStatus as CrewStatus | null | undefined
      if (!status) continue
      const where = `team_members ${row.id}`
      if (row.status !== teamStatusOf(status)) errors.push(`${where}: status "${row.status}" does not follow the crew status "${status}".`)
      const decided = isDecidedCrewRow(status, row.waitlistReason ?? null)
      if (decided !== !!row.decidedAt || (!decided && row.decidedBy != null)) errors.push(`${where}: decidedAt/decidedBy must be set only on a decided row.`)
      if (row.decidedAt && row.appliedAt && (row.decidedAt as Date).getTime() < (row.appliedAt as Date).getTime()) errors.push(`${where}: decided before it applied.`)
      const operationId = teamOwner.get(row.teamId) ?? ''
      if (status === 'waitlisted') {
        if (!row.waitlistPosition || !row.waitlistReason) errors.push(`${where}: a waitlisted row needs a position and a reason.`)
        else positions.set(operationId, [...positions.get(operationId) ?? [], row.waitlistPosition])
      }
      else if (row.waitlistPosition != null || row.waitlistReason != null) errors.push(`${where}: only a waitlisted row has a waiting list place.`)
      const submission = row.submissionId ? submissions.get(row.submissionId) : undefined
      if (!submission) errors.push(`${where}: the application has no seeded submission.`)
      else if (submission.userId !== row.userId || submission.formId !== formOf.get(operationId)) errors.push(`${where}: the submission is not this person's on the operation's form.`)
    }
    for (const [operationId, list] of positions) {
      const sorted = [...list].sort((a, b) => a - b)
      if (sorted.some((position, index) => position !== index + 1)) errors.push(`operation ${operationId}: waiting list positions are not 1..${sorted.length}.`)
    }
    return errors
  },
})

type Context = SeedContext<CrewSeedSettings>

type OperationRow = { id: string, slug: string, name: Translated, status: string, startsAt: Date, endsAt: Date | null }
type MemberRow = typeof schema.teamMembers.$inferInsert
type UserRow = { id?: number, name: string, email: string, phone?: string | null, locale?: string | null }

type People = {
  /** The users of the personas: their applications are approved. */
  personaIds: Set<number>
  /** Who decides applications: the first `admin` persona, else nobody (`decidedBy` null). */
  staffId: number | null
  /** `<operation id>:<user id>` of project members: approved, since they work on a project of the operation. */
  projectMembers: Set<string>
}

const DAY = 86_400_000

/** A date between `from` and `to` (whole days, `from` when `to` is earlier). */
const between = (ctx: Context, from: Date, to: Date): Date =>
  ctx.at(ctx.rng.int(0, Math.max(0, Math.floor((to.getTime() - from.getTime()) / DAY))), from)

const textIn = (value: Translated, locale: string): string =>
  typeof value === 'string' ? value : value[locale] ?? value.en ?? Object.values(value)[0] ?? ''

/** The application form: the app's, else the neutral sample, checked the way crew's settings route checks a form. */
function crewFormDefinition(ctx: Context, settings: CrewSeedSettings): FormDefinition {
  const definition = settings.form === undefined
    ? ctx.services.forms.sampleForm({ t: ctx.t, access: { auth: 'user' } })
    : ctx.services.forms.parse(settings.form)
  if ((definition.access?.auth ?? 'none') !== 'user') {
    throw new Error('[crew] the seed\'s crew form must require a signed-in user (access: { auth: \'user\' }).')
  }
  if (definition.storage !== 'db') throw new Error('[crew] the seed\'s crew form must store its submissions (storage: \'db\').')
  return definition
}

function planPeople(ctx: Context): People {
  const personas = ctx.services.users.personas()
  const projectOwner = new Map(ctx.refs(schema.projects).all().map(project => [project.id as string, project.ownerId ?? null]))
  const projectMembers = new Set(ctx.refs(schema.projectMembers).all().map(member => `${projectOwner.get(member.projectId)}:${member.userId}`))
  return {
    personaIds: new Set(personas.map(persona => persona.user.id)),
    staffId: personas.find(persona => persona.roles.includes('admin'))?.user.id ?? null,
    projectMembers,
  }
}

/** The operations the operations seed made (`demo-<key>`), with their item key. */
function seededOperations(ctx: Context): Array<{ row: OperationRow, key: string }> {
  return (ctx.refs(schema.operations).all() as unknown as OperationRow[]).flatMap((row) => {
    const key = seedOperationKey(row.slug)
    return key ? [{ row, key }] : []
  })
}

type PlanInput = {
  operation: { row: OperationRow, key: string }
  definition: FormDefinition
  people: People
  decorations: Map<string, Record<string, unknown>>
  formRefs: Map<string, string>
}

function planOperation(ctx: Context, settings: CrewSeedSettings, input: PlanInput) {
  const { operation: { row: operation, key }, definition, people, decorations } = input
  const teams = ctx.services.teams.teams({ operationKey: key })
  const teamRows = teams.map(team => ctx.refs(schema.teams).byId(team.id))
  const teamIds = new Set(teams.map(team => team.id))
  const members = (ctx.refs(schema.teamMembers).all() as MemberRow[]).filter(member => teamIds.has(member.teamId))
  const ended = operation.status === 'wrapped_up' || (!!operation.endsAt && operation.endsAt.getTime() < ctx.now.getTime())
  const started = operation.startsAt.getTime() <= ctx.now.getTime()
  const mainLocale = ctx.locales[0] ?? 'en'

  // Applications open when the first team of the operation was made (members join after that), and close when it starts.
  const opensAt = teamRows.length
    ? new Date(Math.min(...teamRows.map(team => (team.createdAt as Date).getTime())))
    : ctx.at('-30d', started ? operation.startsAt : ctx.now)
  const operationName = textIn(operation.name, mainLocale)
  const form = ctx.row(schema.forms, ctx.services.forms.form({
    id: ctx.id('frm'),
    slug: seedCrewFormSlug(key),
    name: mainLocale === 'da' ? `Crew-ansøgning: ${operationName}` : `Crew application: ${operationName}`,
    definition,
    createdAt: ctx.at(-ctx.rng.int(1, 7), opensAt),
  }))
  const formRef = { id: form.id as string, slug: form.slug as string, version: 1, definition: form.definition as FormDefinition }
  const defaultTeamId = teams[0]?.id ?? null
  // The team applications land in offers the form on its public page ("Apply").
  if (defaultTeamId) input.formRefs.set(defaultTeamId, formRef.id)

  const phoneField = ((useRuntimeConfig().crew as CrewRuntimeConfig | undefined)?.phoneField) ?? 'phone'
  const weights = seedCrewStatusWeights(settings.statuses, ended)
  const seen = new Set<number>()
  type Planned = { member: MemberRow, status: CrewStatus, values: Record<string, unknown> }
  const planned: Planned[] = []
  for (const member of members) {
    const team = teams.find(candidate => candidate.id === member.teamId)!
    const user = ctx.refs(schema.users).byId(member.userId) as unknown as UserRow
    const appliedAt = member.createdAt as Date
    // Personas, team leads and project members are on the crew; a person on two teams of the operation (the pool ran out)
    // keeps the first as their application, and the second is withdrawn, as an invite does to a second crew row.
    let status: CrewStatus
    if (seen.has(member.userId)) status = 'withdrawn'
    else if (people.personaIds.has(member.userId) || ctx.services.teams.isLead(team.kind, member.role) || people.projectMembers.has(`${operation.id}:${member.userId}`)) status = 'approved'
    else status = ctx.rng.weighted(weights)
    seen.add(member.userId)
    const waitlistReason = status === 'waitlisted' ? (ctx.rng.chance(settings.manualWaitlistShare) ? 'manual' : 'capacity') : null
    const decided = isDecidedCrewRow(status, waitlistReason)
    const decidedAt = decided ? between(ctx, appliedAt, started ? operation.startsAt : ctx.now) : null
    const locale = user.locale || (ctx.locales.length > 1 && ctx.rng.chance(0.25) ? ctx.rng.pick(ctx.locales.slice(1)) : mainLocale)

    const values: Record<string, unknown> = { name: user.name, email: user.email }
    if (user.phone) values[phoneField] = user.phone
    const answers = ctx.services.forms.answers(definition, ctx.rng, {
      locale,
      now: ctx.now,
      faker: ctx.faker,
      emailDomain: ctx.config.emailDomain,
      ...(ctx.config.phone ? { phone: () => ctx.phone() } : {}),
      values,
    })
    const submission = ctx.row(schema.formSubmissions, ctx.services.forms.submission({
      id: ctx.id('fsb'),
      form: formRef,
      answers,
      userId: member.userId,
      locale,
      createdAt: appliedAt,
    }))
    planned.push({
      member,
      status,
      values: {
        crewStatus: status,
        status: teamStatusOf(status),
        // Only an approved person holds a role that grants; an applicant holds the ladder's lowest, as crew's apply does.
        role: status === 'approved' ? member.role : ctx.services.teams.roles(team.kind)[0],
        // An application is not added by anybody (crew's apply leaves `addedBy` empty).
        addedBy: null,
        appliedAt,
        decidedAt,
        decidedBy: decided ? people.staffId : null,
        submissionId: submission.id,
        waitlistPosition: null,
        waitlistReason,
        locale,
      },
    })
  }

  // Waiting list places count from 1, in the order people applied.
  planned.filter(entry => entry.status === 'waitlisted')
    .sort((a, b) => (a.values.appliedAt as Date).getTime() - (b.values.appliedAt as Date).getTime() || String(a.member.id).localeCompare(String(b.member.id)))
    .forEach((entry, index) => {
      entry.values.waitlistPosition = index + 1
    })
  for (const entry of planned) {
    decorations.set(entry.member.id!, entry.values)
    ctx.services.crew.record({ member: { id: entry.member.id!, teamId: entry.member.teamId, userId: entry.member.userId, role: entry.values.role as string, crewStatus: entry.status, operationKey: key, operationId: operation.id } })
  }

  // A crew that waitlists people because it is full has reached its capacity; otherwise there is room left (or no limit).
  const approved = planned.filter(entry => entry.status === 'approved').length
  const full = planned.some(entry => entry.values.waitlistReason === 'capacity')
  const capacity = full ? approved : ended || ctx.rng.chance(0.3) ? null : approved + ctx.rng.int(2, 10)
  ctx.row(schema.crewSettings, {
    operationId: operation.id,
    formId: formRef.id,
    defaultTeamId,
    capacity,
    waitlist: true,
    previousCrewFirst: ctx.rng.chance(0.3),
    opensAt,
    closesAt: started ? operation.startsAt : null,
    statusEmails: null,
    // No role mapping presets are seeded; later saves never add them.
    presets: false,
    createdAt: opensAt,
    updatedAt: opensAt,
  })
  ctx.services.crew.record({ operation: { operationKey: key, operationId: operation.id, formId: formRef.id, formSlug: formRef.slug, defaultTeamId } })

  if (!ended && teams.length) planInvites(ctx, settings, operation, teams.map(team => ({ id: team.id, kind: team.kind })), people.staffId)
}

/** Invite links of an operation that has not ended: an active one, a revoked one and an expired one, in turn. */
function planInvites(ctx: Context, settings: CrewSeedSettings, operation: OperationRow, teams: Array<{ id: string, kind: string }>, staffId: number | null) {
  const states = ['active', 'revoked', 'expired'] as const
  const count = ctx.count(settings.invites)
  for (let index = 0; index < count; index++) {
    const state = states[index % states.length]!
    const team = teams[index % teams.length]!
    const roles = ctx.services.teams.roles(team.kind)
    // Mostly the lowest role; now and then a lead invite.
    const role = ctx.rng.chance(0.2) ? roles[roles.length - 1]! : roles[0]!
    const createdAt = state === 'expired' ? ctx.at(-(CREW_INVITE_DEFAULT_DAYS + ctx.rng.int(1, 20))) : ctx.at(-ctx.rng.int(1, 10))
    const maxUses = ctx.rng.pick([1, 5, 10])
    // The token is never shown again, so a seeded invite only has a hash nobody can open (a random value, no token).
    const token = Array.from({ length: 43 }, () => ctx.rng.pick([...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'])).join('')
    ctx.row(schema.crewInvites, {
      id: ctx.id('civ'),
      operationId: operation.id,
      teamId: team.id,
      role,
      tokenHash: token,
      prefix: `cvt_${token.slice(0, 4)}`,
      maxUses,
      uses: state === 'active' ? ctx.rng.int(0, maxUses - 1) : ctx.rng.int(0, maxUses),
      expiresAt: ctx.at(CREW_INVITE_DEFAULT_DAYS, createdAt),
      createdBy: staffId,
      createdAt,
      revokedAt: state === 'revoked' ? between(ctx, createdAt, ctx.now) : null,
    })
  }
}
