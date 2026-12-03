import { describe, expect, it, vi } from 'vitest'
import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { defineSeed } from '@frigear-nu/module-kit/seed'
import type { SeedConfig, SeedDefinition } from '@frigear-nu/module-kit/seed'
import { planSeed } from '@frigear-nu/module-kit/seed/testing'
import { seedOperationStatus } from '@frigear-nu/operations/seed'
import { crewSeedServices } from '@frigear-nu/crew/seed'
import { ladderKeys, mergeTeamLadders, roleAtLeast } from '@frigear-nu/teams/utils'
import type { UsersSeedPersona, UsersSeedServices } from '@frigear-nu/users'
import * as shiftsSchema from '../../src/runtime/server/db/schema.sqlite'
import { SHIFT_SWAP_STATUSES, SWAP_TRANSITIONS, isActiveAssignment, isLiveSwap } from '../../src/runtime/utils/status'
import { effectiveCapacity } from '../../src/runtime/utils/guards'
import { seedSwapStatuses } from '../../src/runtime/seed'

// The tables the shifts seed reads, as the app's merged schema has them (only the columns the seeds touch), and shifts' own.
const users = sqliteTable('users', {
  id: integer().primaryKey({ autoIncrement: true }),
  email: text().notNull().unique(),
  name: text().notNull(),
  createdAt: integer({ mode: 'timestamp' }).notNull(),
})
const operations = sqliteTable('operations', {
  id: text().primaryKey(),
  slug: text().notNull().unique(),
  name: text({ mode: 'json' }).notNull(),
  status: text().notNull(),
  startsAt: integer({ mode: 'timestamp' }).notNull(),
  endsAt: integer({ mode: 'timestamp' }),
  venueLayout: text({ mode: 'json' }),
})
const teams = sqliteTable('teams', {
  id: text().primaryKey(),
  ownerType: text().notNull(),
  ownerId: text(),
  kind: text().notNull(),
  name: text().notNull(),
  slug: text(),
  createdAt: integer({ mode: 'timestamp' }).notNull(),
})
const teamMembers = sqliteTable('team_members', {
  id: text().primaryKey(),
  teamId: text().notNull(),
  userId: integer().notNull(),
  role: text().notNull(),
  status: text(),
  crewStatus: text(),
  createdAt: integer({ mode: 'timestamp' }).notNull(),
}, t => [uniqueIndex('team_member_unique').on(t.teamId, t.userId)])
const { shiftSchedules, shiftRoles, shiftStations, shifts, shiftAssignments, shiftSwaps, shiftSwapOffers, shiftPerks, shiftEarnedPerks, shiftBroadcasts } = shiftsSchema

vi.mock('@nuxthub/db', () => ({ schema: { ...shiftsSchema, users, operations, teams, teamMembers } }))

const { default: shiftsSeed } = await import('../../src/runtime/server/seed')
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
const keys = ladderKeys(BAR)

/** A stand-in for the users seed: the personas, then 40 filler people. */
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
    for (let index = 0; index < 40; index++) ctx.row(users, { id: ctx.userId(), email: ctx.email(`Filler ${index}`), name: `Filler ${index}`, createdAt: ctx.at('-60d') })
  },
}) as SeedDefinition

/** The operation items of the app's seed config: one that ended, one running (with build-up and teardown), one later. */
const items = [
  { key: 'past', name: 'Past', startsIn: '-40d', days: 3 },
  { key: 'running', name: 'Running', startsIn: '-2d', days: 5, buildUpDays: 2, teardownDays: 1, venueLayout: 'sample' },
  { key: 'later', name: 'Later', startsIn: '+2mo', days: 3 },
]

/** A stand-in for the operations seed over `modules.operations.items`, the sample layout with two stations. */
const operationsSeed = defineSeed({
  name: 'operations',
  tables: [operations],
  plan(ctx) {
    for (const item of items) {
      const startsAt = ctx.at(item.startsIn)
      const endsAt = ctx.at(`+${item.days}d`, startsAt)
      const venueLayout = item.venueLayout
        ? { type: 'FeatureCollection', features: [1, 2].map(n => ({ type: 'Feature', id: `demo-station-${n}`, kind: 'operations.station', label: `Station ${n}`, geometry: { type: 'Point', coordinates: [n, n] }, properties: {} })) }
        : null
      ctx.row(operations, { id: ctx.id('opr'), slug: `demo-${item.key}`, name: item.name, status: seedOperationStatus(startsAt, endsAt, ctx.now), startsAt, endsAt, venueLayout })
    }
  },
}) as SeedDefinition

/** A stand-in for the teams seed: two `bar` teams per operation, eight filler members each (one lead), the `crew` persona on the first. */
const teamsSeed = defineSeed({
  name: 'teams',
  dependsOn: ['users', 'operations'],
  tables: [teams, teamMembers],
  services: () => ({ ...teamsSeedServices(ladders) }),
  plan(ctx) {
    const personas = ctx.services.users.personas()
    const filler = ctx.refs(users).all().map(user => user.id!).filter(id => !personas.some(persona => persona.user.id === id))
    for (const operation of ctx.refs(operations).all()) {
      const operationKey = operation.slug.slice('demo-'.length)
      const pool = ctx.rng.shuffle(filler)
      for (const key of ['bar-1', 'bar-2']) {
        const id = ctx.id('tem')
        ctx.row(teams, { id, ownerType: 'operation', ownerId: operation.id, kind: 'bar', name: key, slug: `demo-${operationKey}-${key}`, createdAt: ctx.at('-30d') })
        ctx.services.teams.addTeam({ id, key, kind: 'bar', slug: `demo-${operationKey}-${key}`, ownerType: 'operation', ownerId: operation.id, operationKey })
        const add = (userId: number, role: string) => ctx.row(teamMembers, { id: ctx.id('tmm'), teamId: id, userId, role, status: null, createdAt: ctx.at('-20d') })
        if (key === 'bar-1') add(ctx.services.users.persona('crew').user.id, 'bartender')
        pool.splice(0, 8).forEach((userId, index) => add(userId, index ? ctx.rng.pick(['volunteer', 'bartender']) : 'lead'))
      }
    }
  },
}) as SeedDefinition

/** A stand-in for the crew seed: most members approved (leads and personas always), the rest applied with the lowest role. */
const crewSeed = defineSeed({
  name: 'crew',
  dependsOn: ['users', 'operations', 'teams'],
  tables: [],
  services: () => ({ ...crewSeedServices() }),
  plan(ctx) {
    const personas = new Set(ctx.services.users.personas().map(persona => persona.user.id))
    const decorations = new Map<string, Record<string, unknown>>()
    for (const team of ctx.services.teams.teams()) {
      const operation = ctx.refs(operations).byId(team.ownerId)
      for (const member of ctx.refs(teamMembers).where({ teamId: team.id })) {
        const approved = personas.has(member.userId) || member.role === 'lead' || ctx.rng.chance(0.7)
        const values = { crewStatus: approved ? 'approved' : 'applied', status: approved ? 'active' : 'pending', role: approved ? member.role : keys[0]! }
        decorations.set(member.id!, values)
        ctx.services.crew.record({ member: { id: member.id!, teamId: team.id, userId: member.userId, role: values.role, crewStatus: values.crewStatus as 'approved', operationKey: team.operationKey!, operationId: operation.id! } })
      }
    }
    ctx.decorate(teamMembers, row => decorations.get(row.id!))
  },
}) as SeedDefinition

const personas = [{ key: 'admin', roles: ['admin'] }, { key: 'crew', roles: ['crew'] }]
const now = '2027-03-01T00:00:00.000Z'
const at = new Date(now).getTime()
const DAY = 86_400_000

const plan = (options: { config?: SeedConfig, size?: 'small' | 'demo', crew?: boolean } = {}) => planSeed({
  seeds: [shiftsSeed as SeedDefinition, teamsSeed, usersSeed, operationsSeed, ...(options.crew === false ? [] : [crewSeed])],
  config: { locales: ['da', 'en'], personas, ...options.config, modules: { operations: { items }, ...options.config?.modules } },
  now,
  size: options.size ?? 'demo',
})

type Plan = Awaited<ReturnType<typeof plan>>

const context = (result: Plan) => {
  const scheduleOf = new Map(result.rows(shiftSchedules).map(row => [row.id, row]))
  const shiftOf = new Map(result.rows(shifts).map(row => [row.id, row]))
  const assignmentOf = new Map(result.rows(shiftAssignments).map(row => [row.id, row]))
  return { scheduleOf, shiftOf, assignmentOf }
}

describe('shifts seed', () => {
  it('gives every operation a published schedule, with shifts inside its dates and its build-up and teardown days', async () => {
    const result = await plan()
    const { scheduleOf } = context(result)
    const operationRows = result.rows(operations)
    expect(result.rows(shiftSchedules)).toHaveLength(3)
    expect(result.rows(shiftSchedules).map(row => row.approval)).toEqual(['lead', 'peer', 'lead'])
    for (const schedule of scheduleOf.values()) {
      expect(schedule.status).toBe('published')
      expect(schedule.publishedAt!.getTime()).toBeLessThanOrEqual(at)
    }
    for (const shift of result.rows(shifts)) {
      const operation = operationRows.find(row => row.id === scheduleOf.get(shift.scheduleId)!.operationId)!
      const item = items.find(candidate => `demo-${candidate.key}` === operation.slug)!
      const from = operation.startsAt.getTime() - (item.buildUpDays ?? 0) * DAY
      const to = operation.endsAt!.getTime() + (item.teardownDays ?? 0) * DAY
      expect(shift.startsAt.getTime()).toBeGreaterThanOrEqual(from)
      expect(shift.endsAt.getTime()).toBeLessThanOrEqual(to)
      expect(shift.endsAt.getTime()).toBeGreaterThan(shift.startsAt.getTime())
      // A past shift was closed by the task; a future one not yet.
      expect(!!shift.closedAt).toBe(shift.endsAt.getTime() <= at)
    }
    // The build-up days of the running operation have shifts.
    const running = operationRows.find(row => row.slug === 'demo-running')!
    expect(result.rows(shifts).some(shift => shift.startsAt.getTime() < running.startsAt.getTime())).toBe(true)
    // Stations on the venue layout's stations, for the schedule checking in at stations.
    const stations = result.rows(shiftStations)
    expect(stations.length).toBeGreaterThan(0)
    expect(stations.filter(station => station.featureId).every(station => station.featureId!.startsWith('demo-station-'))).toBe(true)
  })

  it('assigns approved crew of the team with the role the shift needs, within the capacity, once per person', async () => {
    const result = await plan()
    const { scheduleOf, shiftOf } = context(result)
    const roleOf = new Map(result.rows(shiftRoles).map(row => [row.id, row]))
    const members = result.rows(teamMembers)
    const assignments = result.rows(shiftAssignments)
    expect(assignments.length).toBeGreaterThan(50)
    for (const assignment of assignments) {
      const shift = shiftOf.get(assignment.shiftId)!
      const member = members.find(row => row.teamId === shift.teamId && row.userId === assignment.userId)!
      expect(member.crewStatus).toBe('approved')
      const role = roleOf.get(assignment.shiftRoleId!)!
      expect(role.teamId).toBe(shift.teamId)
      if (role.teamRole) expect(roleAtLeast(keys, member.role, role.teamRole)).toBe(true)
      expect(assignment.checkInCode).toMatch(/^[0-9a-f]{64}$/)
    }
    expect(new Set(assignments.map(row => row.checkInCode)).size).toBe(assignments.length)
    for (const shift of shiftOf.values()) {
      const active = assignments.filter(row => row.shiftId === shift.id && isActiveAssignment(row.status!))
      const capacity = effectiveCapacity({ capacity: shift.capacity ?? null }, { maxPerShift: scheduleOf.get(shift.scheduleId)!.maxPerShift ?? null })
      expect(active.length).toBeLessThanOrEqual(capacity ?? Infinity)
      expect(new Set(active.map(row => row.userId)).size).toBe(active.length)
    }
    // The crew persona works shifts.
    const crew = result.rows(users).find(user => user.email === 'crew@example.test')!
    expect(assignments.some(row => row.userId === crew.id)).toBe(true)
  })

  it('closes past shifts with attendance and check-ins, keeps future ones assigned, and gives perks only to attended', async () => {
    const result = await plan()
    const { shiftOf, assignmentOf } = context(result)
    const statuses = new Set<string>()
    for (const assignment of assignmentOf.values()) {
      const shift = shiftOf.get(assignment.shiftId)!
      if (shift.endsAt.getTime() <= at) {
        expect(['attended', 'no_show', 'cancelled']).toContain(assignment.status)
        statuses.add(assignment.status!)
      }
      else expect(assignment.status).toBe('assigned')
      expect(!!assignment.checkedInAt).toBe(assignment.status === 'attended')
      if (assignment.checkedInAt) {
        expect(['lead', 'station']).toContain(assignment.checkInMethod)
        expect(assignment.checkedInBy).toBeTruthy()
      }
    }
    expect([...statuses].sort()).toEqual(['attended', 'cancelled', 'no_show'])
    const earned = result.rows(shiftEarnedPerks)
    expect(earned.length).toBeGreaterThan(0)
    const perks = new Map(result.rows(shiftPerks).map(row => [row.id, row]))
    for (const row of earned) {
      const assignment = assignmentOf.get(row.assignmentId)!
      expect(assignment.status).toBe('attended')
      expect(row.userId).toBe(assignment.userId)
      expect(row.earnedAt!.getTime()).toBeGreaterThanOrEqual(shiftOf.get(assignment.shiftId)!.endsAt.getTime())
      expect(row.quantity).toBe(perks.get(row.perkId)!.quantity)
      expect(!!row.claimedAt).toBe(row.claimClient === 'vouchers')
    }
    // Every attended assignment of an ended shift earned each perk of its operation.
    const attended = [...assignmentOf.values()].filter(row => row.status === 'attended' && shiftOf.get(row.shiftId)!.closedAt)
    expect(earned).toHaveLength(attended.length * 2)
  })

  it('has a swap in every status the module reaches, one live swap per assignment, approval only under lead', async () => {
    const result = await plan()
    const { scheduleOf, shiftOf, assignmentOf } = context(result)
    const swaps = result.rows(shiftSwaps)
    const offers = result.rows(shiftSwapOffers)
    // Every status of the transition table that a swap reaches from `open` (`rejected` is reserved: nothing moves there).
    expect(seedSwapStatuses().sort()).toEqual(SHIFT_SWAP_STATUSES.filter(status => status !== 'rejected').sort())
    expect(Object.values(SWAP_TRANSITIONS).flat()).not.toContain('rejected')
    expect([...new Set(swaps.map(swap => swap.status))].sort()).toEqual(seedSwapStatuses().sort())
    const live = swaps.filter(swap => isLiveSwap(swap.status!))
    expect(new Set(live.map(swap => swap.assignmentId)).size).toBe(live.length)
    for (const swap of swaps) {
      const assignment = assignmentOf.get(swap.assignmentId)!
      const shift = shiftOf.get(assignment.shiftId)!
      const schedule = scheduleOf.get(shift.scheduleId)!
      expect(shift.startsAt.getTime()).toBeGreaterThan(at)
      if (swap.status === 'pending_approval') expect(schedule.approval).toBe('lead')
      if (isLiveSwap(swap.status!)) expect(assignment.userId).toBe(swap.userId)
      const own = offers.filter(offer => offer.swapId === swap.id)
      if (swap.status === 'completed') {
        const accepted = own.find(offer => offer.status === 'accepted')!
        expect(assignment.userId).toBe(accepted.userId)
        if (accepted.offeredAssignmentId) expect(assignmentOf.get(accepted.offeredAssignmentId)!.userId).toBe(swap.userId)
      }
      if (swap.kind === 'release') expect(own.every(offer => offer.offeredAssignmentId === null)).toBe(true)
      else expect(own.every(offer => offer.offeredAssignmentId)).toBe(true)
      expect(swap.openedAt!.getTime()).toBeLessThanOrEqual(at)
      expect(!!swap.decidedAt).toBe(swap.status === 'completed' || swap.status === 'cancelled')
    }
    // Still at most one active place per person and shift after the handovers.
    const active = [...assignmentOf.values()].filter(row => isActiveAssignment(row.status!)).map(row => `${row.shiftId}:${row.userId}`)
    expect(new Set(active).size).toBe(active.length)
  })

  it('writes broadcasts, no feed tokens, reminders or digest items, and finds its rows again', async () => {
    const result = await plan({ size: 'small' })
    const counts = result.counts()
    expect(counts.shift_broadcasts).toBe(3)
    for (const table of ['shift_feed_tokens', 'shift_reminders', 'shift_digest_items']) expect(counts[table] ?? 0).toBe(0)
    for (const table of [shiftSchedules, shiftRoles, shiftStations, shifts, shiftAssignments, shiftSwaps, shiftSwapOffers, shiftPerks, shiftEarnedPerks, shiftBroadcasts]) {
      expect(result.rows(table).every(row => String(row.id).includes('_seed_'))).toBe(true)
    }
  })

  it('takes the plain active members of a team when crew is not seeded', async () => {
    const result = await plan({ crew: false, size: 'small' })
    const { shiftOf } = context(result)
    const members = result.rows(teamMembers)
    expect(result.rows(shiftAssignments).length).toBeGreaterThan(0)
    for (const assignment of result.rows(shiftAssignments)) {
      const member = members.find(row => row.teamId === shiftOf.get(assignment.shiftId)!.teamId && row.userId === assignment.userId)
      expect(member).toBeTruthy()
      expect(member!.status ?? null).toBeNull()
    }
  })

  it('is the same plan for the same seed', async () => {
    const [a, b] = await Promise.all([plan({ size: 'small' }), plan({ size: 'small' })])
    expect(JSON.stringify(a.rows(shiftSwaps))).toBe(JSON.stringify(b.rows(shiftSwaps)))
    expect(JSON.stringify(a.rows(shiftAssignments))).toBe(JSON.stringify(b.rows(shiftAssignments)))
  })
})
