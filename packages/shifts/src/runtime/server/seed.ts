import { schema } from '@nuxthub/db'
import { and, not, or, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { defineSeed, matchSeedRows } from '@frigear-nu/module-kit/seed'
import type { SeedContext, SeedMarks, SeedTableMatch } from '@frigear-nu/module-kit/seed'
import { operationsSeedSettings, seedOperationKey } from '@frigear-nu/operations/seed'
import type {} from '@frigear-nu/teams/seed'
import type {} from '@frigear-nu/crew/seed'
import type {} from '@frigear-nu/users'
import type { ShiftApproval, ShiftAssignmentStatus, ShiftCoverage, ShiftHandover, ShiftCheckInMethod, ShiftGuards, ShiftSwapKind, ShiftSwapStatus, Translated } from '../../types'
import { effectiveCapacity, shiftGuardWarnings } from '../utils/guards'
import type { GuardShift } from '../utils/guards'
import { DEFAULT_SCHEDULE_SETTINGS, allowedSwapKinds, allowsSwapKind, validScheduleSettings } from '../utils/settings'
import { isActiveAssignment, isLiveSwap } from '../utils/status'
import { NEUTRAL_SHIFT_PERKS, SEED_SHIFT_SLOTS, seedCheckInCode, seedClockMinutes, seedShiftWindow, seedSwapStatuses, shiftSeedPerkSchema, shiftsSeedSettings } from '../seed'
import type { ShiftsSeedSettings } from '../seed'
import { shiftsPerkInput, shiftsScheduleInput } from './utils/shifts-schemas'

/**
 * Shifts of every seeded operation: one published schedule each (approval `lead` and `peer` in turn), a crew role and a
 * lead role per team, stations on the venue layout's stations, shifts in the app's slots on every day of the operation
 * (plus the build-up and teardown days its operation item declares), assignments of the approved crew (plain active
 * members without crew), check-ins and earned perks on the past shifts, swaps in every status the module reaches, and a
 * few broadcasts. Nothing is sent: rows are written, no hook fires and no notification goes out. Feed tokens, reminders
 * and digest items are what the app makes while it runs; `cleanup.also` removes those hanging off demo rows.
 */
export default defineSeed({
  name: 'shifts',
  dependsOn: ['users', 'operations', 'teams', 'crew'],
  optional: ['crew'],
  tables: [
    schema.shiftSchedules,
    schema.shiftRoles,
    schema.shiftStations,
    schema.shifts,
    schema.shiftAssignments,
    schema.shiftSwaps,
    schema.shiftSwapOffers,
    schema.shiftPerks,
    schema.shiftEarnedPerks,
    schema.shiftBroadcasts,
  ],
  // App-made only: a calendar feed secret a person creates, the reminders the send task claims and the digest items the
  // close task claims (seeding them would keep real ones from going out).
  skip: ['shift_feed_tokens', 'shift_reminders', 'shift_digest_items'],
  settings: shiftsSeedSettings,
  cleanup: { also: shiftsSeedCleanup() },
  plan(ctx, settings) {
    const state = planState(ctx)
    for (const [index, operation] of seededOperations(ctx).entries()) planOperation(ctx, settings, state, operation, index)
    planSwaps(ctx, settings, state)
    writeRows(ctx, state)
  },
  validate(plan) {
    const errors: string[] = []
    const schedules = new Map(plan.rows(schema.shiftSchedules).map(row => [row.id as string, row]))
    const roles = new Map(plan.rows(schema.shiftRoles).map(row => [row.id as string, row]))
    const shifts = new Map(plan.rows(schema.shifts).map(row => [row.id as string, row]))
    const assignments = new Map(plan.rows(schema.shiftAssignments).map(row => [row.id as string, row]))
    const members = plan.rows(schema.teamMembers) as Array<{ teamId: string, userId: number, status?: string | null, crewStatus?: string | null }>
    const holds = (teamId: string, userId: number) => members.some(member => member.teamId === teamId && member.userId === userId
      && (member.crewStatus ? member.crewStatus === 'approved' : member.status == null || member.status === 'active'))
    for (const shift of shifts.values()) {
      const schedule = schedules.get(shift.scheduleId)
      if (!schedule) errors.push(`shift ${shift.id}: its schedule is not seeded.`)
      if ((shift.endsAt as Date).getTime() <= (shift.startsAt as Date).getTime()) errors.push(`shift ${shift.id}: it ends before it starts.`)
      if (shift.shiftRoleId && roles.get(shift.shiftRoleId)?.teamId !== shift.teamId) errors.push(`shift ${shift.id}: its role is not of its team.`)
    }
    const active = new Map<string, number[]>()
    for (const assignment of assignments.values()) {
      const where = `shift_assignments ${assignment.id}`
      const shift = shifts.get(assignment.shiftId)
      if (!shift) {
        errors.push(`${where}: its shift is not seeded.`)
        continue
      }
      if (!holds(shift.teamId, assignment.userId)) errors.push(`${where}: the person is not approved crew (or an active member) of the shift's team.`)
      if (shift.closedAt && assignment.status === 'assigned') errors.push(`${where}: a past shift is attended, a no-show or cancelled.`)
      if (!!assignment.checkedInAt !== (assignment.status === 'attended')) errors.push(`${where}: only an attended assignment is checked in.`)
      if (isActiveAssignment(assignment.status ?? 'assigned')) active.set(shift.id as string, [...active.get(shift.id as string) ?? [], assignment.userId])
    }
    for (const [shiftId, people] of active) {
      const shift = shifts.get(shiftId)!
      const capacity = effectiveCapacity({ capacity: shift.capacity ?? null }, { maxPerShift: schedules.get(shift.scheduleId)?.maxPerShift ?? null })
      if (capacity !== null && people.length > capacity) errors.push(`shift ${shiftId}: ${people.length} people on a shift that takes ${capacity}.`)
      if (new Set(people).size !== people.length) errors.push(`shift ${shiftId}: a person holds two places on it.`)
    }
    for (const earned of plan.rows(schema.shiftEarnedPerks)) {
      const assignment = assignments.get(earned.assignmentId)
      if (assignment?.status !== 'attended' || !shifts.get(assignment.shiftId)?.closedAt) errors.push(`shift_earned_perks ${earned.id}: only an attended assignment of an ended shift earns a perk.`)
    }
    const reachable = seedSwapStatuses()
    const live = new Set<string>()
    const offers = plan.rows(schema.shiftSwapOffers)
    for (const swap of plan.rows(schema.shiftSwaps)) {
      const where = `shift_swaps ${swap.id}`
      const status = swap.status as ShiftSwapStatus
      const assignment = assignments.get(swap.assignmentId)
      const shift = assignment ? shifts.get(assignment.shiftId) : undefined
      const schedule = shift ? schedules.get(shift.scheduleId) : undefined
      if (!assignment || !shift || !schedule) {
        errors.push(`${where}: its assignment is not seeded.`)
        continue
      }
      if (!reachable.includes(status)) errors.push(`${where}: no swap reaches "${status}".`)
      if (status === 'pending_approval' && schedule.approval !== 'lead') errors.push(`${where}: waits for approval on a schedule without lead approval.`)
      if (isLiveSwap(status)) {
        if (live.has(swap.assignmentId)) errors.push(`${where}: a second live swap of the assignment.`)
        live.add(swap.assignmentId)
        if (assignment.status !== 'assigned' || assignment.userId !== swap.userId || shift.closedAt) errors.push(`${where}: a live swap is on an assigned future shift its opener holds.`)
      }
      const accepted = offers.filter(offer => offer.swapId === swap.id && offer.status === 'accepted')
      if ((status === 'accepted' || status === 'pending_approval' || status === 'completed') !== (accepted.length === 1)) errors.push(`${where}: an accepted swap has exactly one accepted offer.`)
      if (status === 'offered' && !offers.some(offer => offer.swapId === swap.id && offer.status === 'offered')) errors.push(`${where}: offered without a waiting offer.`)
      if (status === 'completed' && assignment.userId !== accepted[0]?.userId) errors.push(`${where}: the shift did not change hands.`)
    }
    return errors
  },
})

type Context = SeedContext<ShiftsSeedSettings>

const MINUTE = 60_000
const TIME_ZONE = 'UTC'

type OperationRow = { id: string, slug: string, startsAt: Date, endsAt: Date | null, venueLayout?: { features?: Array<{ id?: unknown, kind?: unknown, label?: unknown }> } | null }

type Person = { userId: number, role: string }

type TeamPlan = {
  id: string
  key: string
  kind: string
  people: Person[]
  /** The approved leads of the team (lead role and up). */
  leads: number[]
  crewRoleId: string
  leadRoleId: string | null
  leadRole: string | null
  location: { name: Translated, featureId: string } | null
}

type SchedulePlan = {
  id: string
  operationId: string
  approval: ShiftApproval
  coverage: ShiftCoverage
  handover: ShiftHandover
  guards: ShiftGuards
  maxPerShift: number
  modes: ShiftCheckInMethod[]
  createdAt: Date
  publishedAt: Date
}

type ShiftPlan = {
  id: string
  schedule: SchedulePlan
  team: TeamPlan
  roleId: string
  /** The lowest team role the shift's role needs; `null` is anybody on the team. */
  roleMin: string | null
  startsAt: Date
  endsAt: Date
  capacity: number | null
  location: { name: Translated, featureId: string } | null
  notes: Translated | null
  closedAt: Date | null
}

type AssignmentPlan = {
  id: string
  shift: ShiftPlan
  userId: number
  status: ShiftAssignmentStatus
  checkInCode: string
  checkedInAt: Date | null
  checkedInBy: number | null
  checkInMethod: ShiftCheckInMethod | null
  assignedBy: number | null
  createdAt: Date
  updatedAt: Date
}

type SwapPlan = {
  id: string
  assignment: AssignmentPlan
  userId: number
  kind: ShiftSwapKind
  wantedAssignmentId: string | null
  status: ShiftSwapStatus
  openedAt: Date
  decidedAt: Date | null
  updatedAt: Date
  offers: Array<{ id: string, userId: number, offeredAssignmentId: string | null, status: string, decidedAt: Date | null, approvedBy: number | null, createdAt: Date, updatedAt: Date }>
}

type State = {
  personaIds: Set<number>
  /** The first `admin` persona: staff who assign, approve and broadcast when no lead does. */
  staffId: number | null
  /** The operation items of the app's seed config, by key (build-up and teardown days). */
  items: Map<string, { buildUpDays?: unknown, teardownDays?: unknown }>
  schedules: Array<{ plan: SchedulePlan, name: Translated, checkIn: unknown }>
  roles: Array<{ id: string, scheduleId: string, teamId: string, teamRole: string | null, name: Translated, createdAt: Date }>
  stations: Array<{ id: string, scheduleId: string, teamId: string, name: Translated, featureId: string | null, createdAt: Date }>
  shifts: ShiftPlan[]
  assignments: AssignmentPlan[]
  swaps: SwapPlan[]
  perks: Array<{ id: string, operationId: string, teamId: string | null, name: Translated, voucherType: string, quantity: number, createdAt: Date }>
  broadcasts: Array<Record<string, unknown>>
  /** The places each person holds (assigned or attended), for the guards. */
  holding: Map<number, GuardShift[]>
}

/** A time between `from` and `to`, to the minute (`from` when `to` is earlier). */
function between(ctx: Context, from: Date, to: Date): Date {
  const span = Math.max(0, to.getTime() - from.getTime())
  return new Date(from.getTime() + Math.floor(ctx.rng.next() * (span / MINUTE)) * MINUTE)
}

const minDate = (...dates: Date[]) => new Date(Math.min(...dates.map(date => date.getTime())))

function planState(ctx: Context): State {
  const personas = ctx.services.users.personas()
  const parsed = operationsSeedSettings.safeParse(ctx.config.modules?.operations ?? {})
  const items = new Map((parsed.success ? parsed.data.items ?? [] : []).map(item => [item.key, item as { buildUpDays?: unknown, teardownDays?: unknown }]))
  return {
    personaIds: new Set(personas.map(persona => persona.user.id)),
    staffId: personas.find(persona => persona.roles.includes('admin'))?.user.id ?? null,
    items,
    schedules: [],
    roles: [],
    stations: [],
    shifts: [],
    assignments: [],
    swaps: [],
    perks: [],
    broadcasts: [],
    holding: new Map(),
  }
}

/** The operations the operations seed made (`demo-<key>`), with their item key. */
function seededOperations(ctx: Context): Array<{ row: OperationRow, key: string }> {
  return (ctx.refs(schema.operations).all() as unknown as OperationRow[]).flatMap((row) => {
    const key = seedOperationKey(row.slug)
    return key ? [{ row, key }] : []
  })
}

/**
 * The people a team's shifts may go to: its approved crew (`ctx.services.crew`), or its active plain members when crew is
 * not seeded. Each holds an explicit role on the team, as `shiftsEligibility` asks.
 */
function teamPeople(ctx: Context, operationKey: string, teamId: string): Person[] {
  const crew = (ctx.services as Partial<typeof ctx.services>).crew
  if (crew) {
    return crew.members({ operationKey, status: 'approved' }).filter(member => member.teamId === teamId)
      .map(member => ({ userId: member.userId, role: member.role }))
  }
  return (ctx.refs(schema.teamMembers).all() as Array<{ teamId: string, userId: number, role: string, status?: string | null }>)
    .filter(member => member.teamId === teamId && (member.status == null || member.status === 'active'))
    .map(member => ({ userId: member.userId, role: member.role }))
}

const eligible = (ctx: Context, team: TeamPlan, person: Person, roleMin: string | null) =>
  !roleMin || ctx.services.teams.roleAtLeast(team.kind, person.role, roleMin)

/** The station features of an operation's venue layout (`operations.station`). */
function stationFeatures(operation: OperationRow): Array<{ id: string, label: Translated | null }> {
  return (operation.venueLayout?.features ?? [])
    .filter(feature => feature.kind === 'operations.station' && typeof feature.id === 'string')
    .map(feature => ({ id: feature.id as string, label: (feature.label ?? null) as Translated | null }))
}

function planOperation(ctx: Context, settings: ShiftsSeedSettings, state: State, operation: { row: OperationRow, key: string }, index: number) {
  const { row, key } = operation
  const seedTeams = ctx.services.teams.teams({ operationKey: key })
  if (!seedTeams.length) return
  const window = seedShiftWindow(row, state.items.get(key))
  const slots = settings.slots ?? SEED_SHIFT_SLOTS[ctx.size]
  const maxPerShift = ctx.count(settings.maxPerShift)

  // The schedule: published a little before the first shift day (or now, whichever is earlier). Approval alternates,
  // starting with `lead`, so swaps waiting for a lead's approval exist with a single operation too.
  const approval: ShiftApproval = index % 2 === 0 ? 'lead' : 'peer'
  const features = stationFeatures(row)
  const stations = index % 2 === 0
  const createdAt = ctx.at(-ctx.rng.int(10, 20), minDate(ctx.now, window.from))
  const publishedAt = between(ctx, ctx.at(1, createdAt), ctx.at(5, createdAt))
  const input = shiftsScheduleInput.parse({
    operationId: row.id,
    name: ctx.t({ da: 'Vagtplan', en: 'Shift schedule' }),
    ...DEFAULT_SCHEDULE_SETTINGS,
    approval,
    minPerShift: 1,
    maxPerShift,
    guards: { maxShiftsPerDay: 2, minRestHours: null },
    checkIn: stations ? { modes: ['station', 'daily'] } : null,
    autoNoShow: false,
  })
  if (!validScheduleSettings(input)) throw new Error('[shifts] the seed\'s schedule settings do not fit together.')
  const schedule: SchedulePlan = {
    id: ctx.id('shs'),
    operationId: row.id,
    approval: input.approval,
    coverage: input.coverage,
    handover: input.handover,
    guards: input.guards ?? {},
    maxPerShift,
    modes: ['lead', ...(input.checkIn?.modes ?? []).filter((mode): mode is 'station' | 'location' => mode === 'station' || mode === 'location')],
    createdAt,
    publishedAt: minDate(publishedAt, ctx.now),
  }
  state.schedules.push({ plan: schedule, name: input.name as Translated, checkIn: input.checkIn ?? null })

  // Per team: a crew role anybody on the team holds, and a lead role from the ladder's `leadFrom`.
  const teams: TeamPlan[] = seedTeams.map((team, teamIndex) => {
    const ladder = ctx.services.teams.ladder(team.kind)
    const people = teamPeople(ctx, key, team.id)
    const crewRoleId = ctx.id('shr')
    state.roles.push({ id: crewRoleId, scheduleId: schedule.id, teamId: team.id, teamRole: null, name: ctx.t({ da: 'Crew', en: 'Crew' }), createdAt })
    let leadRoleId: string | null = null
    if (ladder.leadFrom) {
      leadRoleId = ctx.id('shr')
      state.roles.push({ id: leadRoleId, scheduleId: schedule.id, teamId: team.id, teamRole: ladder.leadFrom, name: ctx.t({ da: 'Vagtleder', en: 'Shift lead' }), createdAt })
    }
    const feature = features.length ? features[teamIndex % features.length]! : null
    const location = feature ? { name: feature.label ?? ctx.t({ da: `Station ${teamIndex + 1}`, en: `Station ${teamIndex + 1}` }), featureId: feature.id } : null
    if (stations) {
      state.stations.push({ id: ctx.id('sst'), scheduleId: schedule.id, teamId: team.id, name: location?.name ?? ctx.t({ da: `Station ${teamIndex + 1}`, en: `Station ${teamIndex + 1}` }), featureId: feature?.id ?? null, createdAt })
    }
    return {
      id: team.id,
      key: team.key,
      kind: team.kind,
      people,
      leads: people.filter(person => ctx.services.teams.isLead(team.kind, person.role)).map(person => person.userId),
      crewRoleId,
      leadRoleId,
      leadRole: ladder.leadFrom ?? null,
      location,
    }
  })

  // Shifts: every slot of every day inside the window, per team; the first slot of a day also has a lead shift.
  const shifts: ShiftPlan[] = []
  for (const day of ctx.days(ctx.at(0, window.from), window.to)) {
    for (const team of teams) {
      slots.forEach((slot, slotIndex) => {
        const startsAt = new Date(day.getTime() + seedClockMinutes(slot.start) * MINUTE)
        const endsAt = new Date(day.getTime() + seedClockMinutes(slot.end) * MINUTE)
        if (startsAt.getTime() < window.from.getTime() || endsAt.getTime() > window.to.getTime()) return
        const shift = (roleId: string, roleMin: string | null, capacity: number | null): ShiftPlan => ({
          id: ctx.id('shf'),
          schedule,
          team,
          roleId,
          roleMin,
          startsAt,
          endsAt,
          capacity,
          location: team.location,
          notes: ctx.rng.chance(0.1) ? ctx.t({ da: 'Mød op et kvarter før.', en: 'Arrive a quarter of an hour early.' }) : null,
          // The close task handled the end of a past shift (a few minutes after it).
          closedAt: endsAt.getTime() <= ctx.now.getTime() ? minDate(new Date(endsAt.getTime() + 5 * MINUTE), ctx.now) : null,
        })
        shifts.push(shift(team.crewRoleId, null, ctx.rng.chance(0.2) ? maxPerShift + 1 : null))
        if (slotIndex === 0 && team.leadRoleId) shifts.push(shift(team.leadRoleId, team.leadRole, 1))
      })
    }
  }
  // In time order, a lead shift before the crew shift next to it, so leads are not all taken by crew shifts first.
  shifts.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || Number(!a.roleMin) - Number(!b.roleMin))
  for (const shift of shifts) {
    state.shifts.push(shift)
    planAssignments(ctx, settings, state, shift)
  }

  planPerks(ctx, settings, state, schedule, teams)
  planBroadcasts(ctx, settings, state, schedule, teams)
}

/** Whether `userId` can take `shift` without breaking a guard, leaving out the shifts in `exclude` (given up in a swap). */
function fits(state: State, userId: number, shift: ShiftPlan, exclude: string[] = []): boolean {
  const others = (state.holding.get(userId) ?? []).filter(other => !exclude.includes(other.id))
  return shiftGuardWarnings(shift, others, shift.schedule.guards, TIME_ZONE).length === 0
}

const holdsPlace = (state: State, userId: number, shiftId: string) => (state.holding.get(userId) ?? []).some(other => other.id === shiftId)

const hold = (state: State, userId: number, shift: ShiftPlan) => state.holding.set(userId, [...state.holding.get(userId) ?? [], shift])
const release = (state: State, userId: number, shiftId: string) => state.holding.set(userId, (state.holding.get(userId) ?? []).filter(other => other.id !== shiftId))

/**
 * The people on a shift: eligible (approved crew of the team, role at least the shift's), not on it already and within
 * the guards, each place filled with `fillRate`. Personas come first now and then, so their logins show shifts.
 */
function planAssignments(ctx: Context, settings: ShiftsSeedSettings, state: State, shift: ShiftPlan) {
  const capacity = effectiveCapacity({ capacity: shift.capacity }, { maxPerShift: shift.schedule.maxPerShift }) ?? shift.schedule.maxPerShift
  const places = Array.from({ length: capacity }).filter(() => ctx.rng.chance(settings.fillRate)).length
  if (!places) return
  const shuffled = ctx.rng.shuffle(shift.team.people)
  const candidates = [
    ...shuffled.filter(person => state.personaIds.has(person.userId) && ctx.rng.chance(0.6)),
    ...shuffled.filter(person => !state.personaIds.has(person.userId)),
  ].filter(person => eligible(ctx, shift.team, person, shift.roleMin) && !holdsPlace(state, person.userId, shift.id) && fits(state, person.userId, shift))
  const now = ctx.now.getTime()
  const attendance = Object.entries(settings.attendance).filter(([, weight]) => (weight ?? 0) > 0) as Array<[Exclude<ShiftAssignmentStatus, 'assigned'>, number]>
  for (const person of candidates.slice(0, places)) {
    const ended = shift.endsAt.getTime() <= now
    const started = shift.startsAt.getTime() <= now
    const status: ShiftAssignmentStatus = ended ? (attendance.length ? ctx.rng.weighted(attendance) : 'attended') : started && ctx.rng.chance(0.7) ? 'attended' : 'assigned'
    const createdAt = between(ctx, shift.schedule.publishedAt, minDate(shift.startsAt, ctx.now))
    const attended = status === 'attended'
    const method: ShiftCheckInMethod | null = attended ? ctx.rng.pick(shift.schedule.modes) : null
    const lead = shift.team.leads.filter(id => id !== person.userId)
    const checkedInAt = attended ? minDate(between(ctx, new Date(shift.startsAt.getTime() - 15 * MINUTE), new Date(shift.startsAt.getTime() + 10 * MINUTE)), ctx.now) : null
    state.assignments.push({
      id: ctx.id('sha'),
      shift,
      userId: person.userId,
      status,
      checkInCode: seedCheckInCode(ctx.rng.next),
      checkedInAt,
      // A lead scans the pass; a station or location check-in is the person's own.
      checkedInBy: !attended ? null : method === 'lead' ? (lead.length ? ctx.rng.pick(lead) : state.staffId ?? person.userId) : person.userId,
      checkInMethod: method,
      assignedBy: ctx.rng.chance(0.8) ? state.staffId : (shift.team.leads[0] ?? state.staffId),
      createdAt,
      updatedAt: status === 'assigned' ? createdAt : checkedInAt ?? minDate(new Date(shift.startsAt.getTime() + 30 * MINUTE), ctx.now),
    })
    if (isActiveAssignment(status)) hold(state, person.userId, shift)
  }
}

/** The operation's perks (the app's or the neutral ones), earned by every attended assignment of an ended shift. */
function planPerks(ctx: Context, settings: ShiftsSeedSettings, state: State, schedule: SchedulePlan, teams: TeamPlan[]) {
  const perks = (settings.perks ?? NEUTRAL_SHIFT_PERKS).map(perk => shiftSeedPerkSchema.parse(perk))
  for (const perk of perks) {
    const team = perk.team ? teams.find(candidate => candidate.key === perk.team) : undefined
    if (perk.team && !team) continue
    const values = shiftsPerkInput.parse({ teamId: team?.id ?? null, name: typeof perk.name === 'string' ? perk.name : ctx.t(perk.name), voucherType: perk.voucherType, quantity: perk.quantity })
    state.perks.push({ id: ctx.id('spk'), operationId: schedule.operationId, teamId: values.teamId ?? null, name: values.name as Translated, voucherType: values.voucherType, quantity: values.quantity, createdAt: schedule.createdAt })
  }
}

/** A few messages to the operation's teams, sent by staff (else a lead) since the schedule was published. */
function planBroadcasts(ctx: Context, settings: ShiftsSeedSettings, state: State, schedule: SchedulePlan, teams: TeamPlan[]) {
  for (let index = 0; index < ctx.count(settings.broadcasts); index++) {
    const team = teams[index % teams.length]!
    const sentBy = state.staffId ?? team.leads[0]
    if (sentBy === undefined || !team.people.length) continue
    state.broadcasts.push({
      id: ctx.id('shb'),
      operationId: schedule.operationId,
      teamId: team.id,
      shiftId: null,
      teamRole: null,
      channels: ['email'],
      subject: ctx.t(index % 2 ? { da: 'Husk din vagt', en: 'Remember your shift' } : { da: 'Praktisk information', en: 'Practical information' }),
      message: ctx.t(index % 2
        ? { da: 'Tjek din vagtplan, og mød op i god tid.', en: 'Check your schedule and arrive in good time.' }
        : { da: 'Hent dit armbånd ved indgangen, før din første vagt.', en: 'Pick up your wristband at the entrance before your first shift.' }),
      recipientCount: team.people.length,
      sentBy,
      createdAt: between(ctx, schedule.publishedAt, ctx.now),
    })
  }
}

// --- Swaps -------------------------------------------------------------------------------------

type Exchange = { userId: number, back: AssignmentPlan | null }

/** Whether `assignment` can be swapped now: held, on a future shift (the schedules are published). */
const swappable = (ctx: Context, assignment: AssignmentPlan) => assignment.status === 'assigned' && assignment.shift.startsAt.getTime() > ctx.now.getTime()

/**
 * Somebody who can take `owner`'s shift: eligible for it, not on it, within the guards; on a `trade` also giving one of
 * their own future shifts back that the owner is eligible for and can take. `exclude` are people already offering.
 */
function findExchange(ctx: Context, state: State, owner: AssignmentPlan, kind: ShiftSwapKind, used: Set<string>, exclude: Set<number>): Exchange | null {
  const { shift } = owner
  const ownerPerson = (team: TeamPlan) => team.people.find(person => person.userId === owner.userId)
  for (const person of ctx.rng.shuffle(shift.team.people)) {
    if (person.userId === owner.userId || exclude.has(person.userId)) continue
    if (!eligible(ctx, shift.team, person, shift.roleMin) || holdsPlace(state, person.userId, shift.id)) continue
    if (kind === 'release') {
      if (fits(state, person.userId, shift)) return { userId: person.userId, back: null }
      continue
    }
    const backs = state.assignments.filter(back => back.userId === person.userId && !used.has(back.id) && swappable(ctx, back)
      && back.shift.id !== shift.id && allowsSwapKind(back.shift.schedule, 'trade'))
    for (const back of ctx.rng.shuffle(backs)) {
      const theirs = ownerPerson(back.shift.team)
      if (!theirs || !eligible(ctx, back.shift.team, theirs, back.shift.roleMin) || holdsPlace(state, owner.userId, back.shift.id)) continue
      if (fits(state, person.userId, shift, [back.shift.id]) && fits(state, owner.userId, back.shift, [shift.id])) return { userId: person.userId, back }
    }
  }
  return null
}

/** One swap of every status the module reaches from `open` (`seedSwapStatuses`), then `swaps` more in random statuses. */
function planSwaps(ctx: Context, settings: ShiftsSeedSettings, state: State) {
  const statuses = seedSwapStatuses()
  const wanted = [...statuses, ...Array.from({ length: ctx.count(settings.swaps) }, () => ctx.rng.pick(statuses))]
  const used = new Set<string>()
  for (const status of wanted) planSwap(ctx, state, status, used)
}

function planSwap(ctx: Context, state: State, status: ShiftSwapStatus, used: Set<string>) {
  const needsOffer = status === 'offered' || status === 'accepted' || status === 'pending_approval' || status === 'completed'
  const shuffled = ctx.rng.shuffle(state.assignments.filter(assignment => !used.has(assignment.id) && swappable(ctx, assignment)
    && allowedSwapKinds(assignment.shift.schedule).length
    && (status !== 'pending_approval' || assignment.shift.schedule.approval === 'lead')))
  // Personas first, so their logins show a swap.
  const owners = [...shuffled.filter(owner => state.personaIds.has(owner.userId)), ...shuffled.filter(owner => !state.personaIds.has(owner.userId))]
  for (const owner of owners.slice(0, 40)) {
    for (const kind of ctx.rng.shuffle(allowedSwapKinds(owner.shift.schedule))) {
      const exchange = findExchange(ctx, state, owner, kind, used, new Set())
      if (needsOffer && !exchange) continue
      buildSwap(ctx, state, { owner, kind, status, exchange, used })
      return
    }
  }
}

function buildSwap(ctx: Context, state: State, input: { owner: AssignmentPlan, kind: ShiftSwapKind, status: ShiftSwapStatus, exchange: Exchange | null, used: Set<string> }) {
  const { owner, kind, status, exchange, used } = input
  const now = ctx.now
  const openedAt = between(ctx, owner.createdAt, now)
  const swap: SwapPlan = {
    id: ctx.id('shw'),
    assignment: owner,
    userId: owner.userId,
    kind,
    // Now and then a trade aimed at the shift the offerer gives back.
    wantedAssignmentId: kind === 'trade' && exchange?.back && ctx.rng.chance(0.3) ? exchange.back.id : null,
    status,
    openedAt,
    decidedAt: null,
    updatedAt: openedAt,
    offers: [],
  }
  used.add(owner.id)
  const offer = (who: Exchange, offerStatus: string, decided: boolean, approvedBy: number | null = null) => {
    const createdAt = between(ctx, openedAt, now)
    const decidedAt = decided ? between(ctx, createdAt, now) : null
    if (who.back) used.add(who.back.id)
    swap.offers.push({ id: ctx.id('sho'), userId: who.userId, offeredAssignmentId: who.back?.id ?? null, status: offerStatus, decidedAt, approvedBy, createdAt, updatedAt: decidedAt ?? createdAt })
    swap.updatedAt = new Date(Math.max(swap.updatedAt.getTime(), (decidedAt ?? createdAt).getTime()))
    return swap.offers.at(-1)!
  }
  const second = () => {
    const taken = new Set(swap.offers.map(item => item.userId))
    const other = swap.wantedAssignmentId ? null : findExchange(ctx, state, owner, kind, used, taken)
    return other
  }
  const needsLead = owner.shift.schedule.approval === 'lead' || exchange?.back?.shift.schedule.approval === 'lead'

  switch (status) {
    case 'open':
      // An earlier offer the owner turned down: the swap is open again.
      if (exchange && ctx.rng.chance(0.5)) offer(exchange, 'rejected', true)
      break
    case 'offered': {
      offer(exchange!, 'offered', false)
      const other = second()
      if (other) offer(other, ctx.rng.chance(0.5) ? 'offered' : 'withdrawn', false)
      const withdrawn = swap.offers.find(item => item.status === 'withdrawn')
      if (withdrawn) withdrawn.decidedAt = withdrawn.updatedAt = between(ctx, withdrawn.createdAt, now)
      break
    }
    case 'accepted':
    case 'pending_approval': {
      // `accepted`: the exchange is being carried out (staff or the owner settle it once it is stuck);
      // `pending_approval`: a lead or staff has to approve it.
      const accepted = offer(exchange!, 'accepted', true)
      swap.updatedAt = accepted.decidedAt!
      break
    }
    case 'completed': {
      const approver = needsLead
        ? [...owner.shift.team.leads, ...(exchange!.back?.shift.team.leads ?? [])].find(id => id !== owner.userId && id !== exchange!.userId) ?? state.staffId
        : null
      const accepted = offer(exchange!, 'accepted', true, approver)
      const other = second()
      if (other) {
        const superseded = offer(other, 'superseded', true)
        superseded.decidedAt = superseded.updatedAt = accepted.decidedAt!
      }
      swap.decidedAt = needsLead ? between(ctx, accepted.decidedAt!, now) : accepted.decidedAt
      swap.updatedAt = swap.decidedAt!
      // The shift changed hands with a new pass; in a trade the shift given back too.
      const ownerId = owner.userId
      handOver(ctx, state, owner, exchange!.userId, swap.decidedAt!)
      if (exchange!.back) handOver(ctx, state, exchange!.back, ownerId, swap.decidedAt!)
      break
    }
    case 'cancelled': {
      // Withdrawn by its owner: a waiting offer was not chosen.
      swap.decidedAt = between(ctx, openedAt, now)
      if (exchange && ctx.rng.chance(0.6)) {
        const superseded = offer(exchange, 'superseded', true)
        if (superseded.createdAt.getTime() > swap.decidedAt.getTime()) superseded.createdAt = swap.decidedAt
        superseded.decidedAt = superseded.updatedAt = swap.decidedAt
      }
      swap.updatedAt = swap.decidedAt
      break
    }
    default:
      throw new Error(`[shifts] the seed has no swap in status "${status}".`)
  }
  state.swaps.push(swap)
}

function handOver(ctx: Context, state: State, assignment: AssignmentPlan, to: number, at: Date) {
  release(state, assignment.userId, assignment.shift.id)
  assignment.userId = to
  assignment.checkInCode = seedCheckInCode(ctx.rng.next)
  assignment.updatedAt = at
  hold(state, to, assignment.shift)
}

// --- Rows ----------------------------------------------------------------------------------------

function writeRows(ctx: Context, state: State) {
  for (const { plan, name, checkIn } of state.schedules) {
    ctx.row(schema.shiftSchedules, {
      id: plan.id,
      operationId: plan.operationId,
      name,
      status: 'published',
      coverage: plan.coverage,
      handover: plan.handover,
      approval: plan.approval,
      minPerShift: 1,
      maxPerShift: plan.maxPerShift,
      guards: plan.guards,
      checkIn: checkIn as typeof schema.shiftSchedules.$inferInsert['checkIn'],
      autoNoShow: false,
      autoNoShowMinutes: 30,
      publishedAt: plan.publishedAt,
      createdAt: plan.createdAt,
      updatedAt: plan.publishedAt,
    })
  }
  for (const role of state.roles) ctx.row(schema.shiftRoles, role)
  for (const station of state.stations) ctx.row(schema.shiftStations, { ...station, updatedAt: station.createdAt })
  for (const shift of state.shifts) {
    ctx.row(schema.shifts, {
      id: shift.id,
      scheduleId: shift.schedule.id,
      teamId: shift.team.id,
      shiftRoleId: shift.roleId,
      startsAt: shift.startsAt,
      endsAt: shift.endsAt,
      location: shift.location,
      capacity: shift.capacity,
      notes: shift.notes,
      closedAt: shift.closedAt,
      createdAt: shift.schedule.createdAt,
      updatedAt: shift.schedule.createdAt,
    })
  }
  for (const assignment of state.assignments) {
    ctx.row(schema.shiftAssignments, {
      id: assignment.id,
      shiftId: assignment.shift.id,
      userId: assignment.userId,
      shiftRoleId: assignment.shift.roleId,
      status: assignment.status,
      checkInCode: assignment.checkInCode,
      checkedInAt: assignment.checkedInAt,
      checkedInBy: assignment.checkedInBy,
      checkInMethod: assignment.checkInMethod,
      assignedBy: assignment.assignedBy,
      createdAt: assignment.createdAt,
      updatedAt: assignment.updatedAt,
    })
  }
  for (const swap of state.swaps) {
    ctx.row(schema.shiftSwaps, {
      id: swap.id,
      assignmentId: swap.assignment.id,
      userId: swap.userId,
      kind: swap.kind,
      wantedAssignmentId: swap.wantedAssignmentId,
      status: swap.status,
      openedAt: swap.openedAt,
      decidedAt: swap.decidedAt,
      createdAt: swap.openedAt,
      updatedAt: swap.updatedAt,
    })
    for (const offer of swap.offers) ctx.row(schema.shiftSwapOffers, { ...offer, swapId: swap.id })
  }
  for (const perk of state.perks) ctx.row(schema.shiftPerks, { ...perk, updatedAt: perk.createdAt })
  // Earned perks: the close task gave every attended assignment of an ended shift each perk of its team, at the close.
  for (const assignment of state.assignments) {
    const { shift } = assignment
    if (assignment.status !== 'attended' || !shift.closedAt) continue
    for (const perk of state.perks) {
      if (perk.operationId !== shift.schedule.operationId || (perk.teamId && perk.teamId !== shift.team.id)) continue
      const claimed = ctx.rng.chance(ctx.settings.claimedShare)
      ctx.row(schema.shiftEarnedPerks, {
        id: ctx.id('spg'),
        perkId: perk.id,
        assignmentId: assignment.id,
        userId: assignment.userId,
        voucherType: perk.voucherType,
        quantity: perk.quantity,
        earnedAt: shift.closedAt,
        claimedAt: claimed ? between(ctx, shift.closedAt, ctx.now) : null,
        claimClient: claimed ? 'vouchers' : null,
        revokedAt: null,
      })
    }
  }
  for (const broadcast of state.broadcasts) ctx.row(schema.shiftBroadcasts, broadcast as typeof schema.shiftBroadcasts.$inferInsert)
}

// --- Cleanup -------------------------------------------------------------------------------------

/**
 * Rows the app made on demo data, removed before the demo rows (no foreign keys cascade): schedules, shifts, roles,
 * stations, perks and broadcasts staff added to demo operations, people assigned to demo shifts, their swaps, offers,
 * reminders, digest items and earned perks, and the calendar feed tokens of demo people. Deepest first; each lookup is a
 * subquery on its parents, which are still there, and binds no list.
 */
function shiftsSeedCleanup(): SeedTableMatch[] {
  const { shiftSchedules, shifts, shiftAssignments, shiftSwaps, shiftSwapOffers, shiftReminders, shiftDigestItems, shiftEarnedPerks, shiftPerks, shiftRoles, shiftStations, shiftBroadcasts, shiftFeedTokens } = schema
  const schedulesOnDemo = (seed: SeedMarks) => sql`select ${shiftSchedules.id} from ${shiftSchedules} where ${seed.marked(shiftSchedules.operationId)}`
  const shiftsOnDemo = (seed: SeedMarks) => sql`select ${shifts.id} from ${shifts} where ${shifts.scheduleId} in (${schedulesOnDemo(seed)})`
  const assignmentsOnDemo = (seed: SeedMarks) => sql`select ${shiftAssignments.id} from ${shiftAssignments} where ${shiftAssignments.shiftId} in (${shiftsOnDemo(seed)})`
  const swapsOnDemo = (seed: SeedMarks) => sql`select ${shiftSwaps.id} from ${shiftSwaps} where ${shiftSwaps.assignmentId} in (${assignmentsOnDemo(seed)})`
  const appMade = (where: SQL, id: unknown, seed: SeedMarks) => and(where, not(seed.marked(id)))!
  return [
    matchSeedRows(shiftReminders, (t, seed) => sql`${t.assignmentId} in (${assignmentsOnDemo(seed)})`),
    matchSeedRows(shiftDigestItems, (t, seed) => sql`${t.assignmentId} in (${assignmentsOnDemo(seed)})`),
    matchSeedRows(shiftFeedTokens, (t, seed) => seed.marked(t.userId)),
    matchSeedRows(shiftEarnedPerks, (t, seed) => appMade(or(
      sql`${t.assignmentId} in (${assignmentsOnDemo(seed)})`,
      sql`${t.perkId} in (select ${shiftPerks.id} from ${shiftPerks} where ${seed.marked(shiftPerks.operationId)})`,
    )!, t.id, seed)),
    matchSeedRows(shiftSwapOffers, (t, seed) => appMade(sql`${t.swapId} in (${swapsOnDemo(seed)})`, t.id, seed)),
    matchSeedRows(shiftSwaps, (t, seed) => appMade(sql`${t.assignmentId} in (${assignmentsOnDemo(seed)})`, t.id, seed)),
    matchSeedRows(shiftAssignments, (t, seed) => appMade(sql`${t.shiftId} in (${shiftsOnDemo(seed)})`, t.id, seed)),
    matchSeedRows(shifts, (t, seed) => appMade(sql`${t.scheduleId} in (${schedulesOnDemo(seed)})`, t.id, seed)),
    matchSeedRows(shiftRoles, (t, seed) => appMade(sql`${t.scheduleId} in (${schedulesOnDemo(seed)})`, t.id, seed)),
    matchSeedRows(shiftStations, (t, seed) => appMade(sql`${t.scheduleId} in (${schedulesOnDemo(seed)})`, t.id, seed)),
    matchSeedRows(shiftBroadcasts, (t, seed) => appMade(seed.marked(t.operationId), t.id, seed)),
    matchSeedRows(shiftPerks, (t, seed) => appMade(seed.marked(t.operationId), t.id, seed)),
    matchSeedRows(shiftSchedules, (t, seed) => appMade(seed.marked(t.operationId), t.id, seed)),
  ]
}
