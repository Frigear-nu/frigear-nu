import type { H3Event } from 'h3'
import { db, schema } from '@nuxthub/db'
import { and, asc, count, desc, eq, gte, inArray, lt, ne } from 'drizzle-orm'
import type { z } from 'zod'
import { apiError, chunkParams, validationError } from '@frigear-nu/module-kit/server'
import type { ShiftCheckInSettings, ShiftCopyResultDto, ShiftDto, ShiftScheduleDto, ShiftWithAssigneesDto, Translated } from '../../../types'
import { newId } from '../../utils'
import { validScheduleSettings } from '../../utils/settings'
import { ACTIVE_ASSIGNMENT_STATUSES } from '../../utils/status'
import { shiftByDays } from '@frigear-nu/module-kit/time'
import { slotInstants } from '../../utils/time'
import { toShiftDto, toShiftRoleDto, toShiftScheduleDto } from './shifts-dto'
import type { ShiftRoleRow, ShiftRow, ShiftScheduleRow } from './shifts-dto'
import { getShiftScheduleOr404, shiftsAssigneeDtos, shiftsConfig, shiftsFire, shiftsOperationTeamOr400, shiftsRoleOfOr400, shiftsTeamsById } from './shifts-core'
import type { ShiftEntry } from './shifts-core'
import type { shiftsBulkInput, shiftsRoleInput, shiftsRolePatch, shiftsScheduleInput, shiftsSchedulePatch, shiftsShiftPatch } from './shifts-schemas'

type ScheduleInput = z.output<typeof shiftsScheduleInput>
type SchedulePatch = z.output<typeof shiftsSchedulePatch>
type RoleInput = z.output<typeof shiftsRoleInput>
type RolePatch = z.output<typeof shiftsRolePatch>
type BulkInput = z.output<typeof shiftsBulkInput>
type ShiftPatch = z.output<typeof shiftsShiftPatch>

/**
 * Shift rows per insert. A row binds 11 parameters (`closedAt` is the only `null` literal; `createdAt`/`updatedAt` come
 * from `$defaultFn`), so 8 rows (88) stay within 90 bound parameters, under D1's 100 per statement.
 */
export const SHIFT_INSERT_ROWS = Math.floor(90 / 11)

const cleanGuards = (guards: { maxShiftsPerDay?: number | null, minRestHours?: number | null } | null | undefined) => ({
  ...(guards?.maxShiftsPerDay ? { maxShiftsPerDay: guards.maxShiftsPerDay } : {}),
  ...(guards?.minRestHours ? { minRestHours: guards.minRestHours } : {}),
})

// --- Schedules -------------------------------------------------------------------------------

/** 400 `invalid_schedule_settings` unless the settings fit together (`coverage: 'all'` allows only `handover: 'trade'`). */
function shiftsAssertScheduleSettings(settings: { coverage: string, handover: string }): void {
  if (!validScheduleSettings(settings as Parameters<typeof validScheduleSettings>[0])) {
    throw apiError(400, 'invalid_schedule_settings', 'With coverage "all" volunteers must work every shift they hold: the handover must be "trade".', { coverage: settings.coverage, handover: settings.handover })
  }
}

/** The schedules of an operation (or every one), newest first, with how many shifts each has. */
export async function shiftsListSchedules(operationId?: string, event?: H3Event): Promise<ShiftScheduleDto[]> {
  const rows = await db.select().from(schema.shiftSchedules)
    .where(operationId ? eq(schema.shiftSchedules.operationId, operationId) : undefined)
    .orderBy(desc(schema.shiftSchedules.createdAt), asc(schema.shiftSchedules.id))
    .limit(500)
  if (!rows.length) return []
  const counts = (await Promise.all(chunkParams(rows.map(row => row.id)).map(part => db.select({ scheduleId: schema.shifts.scheduleId, total: count() })
    .from(schema.shifts).where(inArray(schema.shifts.scheduleId, part)).groupBy(schema.shifts.scheduleId)))).flat()
  const byId = new Map(counts.map(row => [row.scheduleId, Number(row.total)]))
  return rows.map(row => toShiftScheduleDto(row, byId.get(row.id) ?? 0, event))
}

/** Creates a draft schedule. 400 `invalid_schedule_settings` when the settings do not fit together. */
export async function shiftsCreateSchedule(input: ScheduleInput): Promise<ShiftScheduleRow> {
  shiftsAssertScheduleSettings(input)
  const [row] = await db.insert(schema.shiftSchedules).values({
    id: newId('shs'),
    operationId: input.operationId,
    name: input.name,
    status: 'draft',
    coverage: input.coverage,
    handover: input.handover,
    approval: input.approval,
    minPerShift: input.minPerShift ?? null,
    maxPerShift: input.maxPerShift ?? null,
    guards: cleanGuards(input.guards),
    checkIn: input.checkIn ? await shiftsCleanCheckIn(input.operationId, input.checkIn) : null,
    autoNoShow: input.autoNoShow,
    autoNoShowMinutes: input.autoNoShowMinutes,
  }).returning()
  return row!
}

/** Check-in settings to store: the team overrides must name teams of the operation (400 on `checkIn.teams`). */
async function shiftsCleanCheckIn(operationId: string, checkIn: NonNullable<ScheduleInput['checkIn']>): Promise<ShiftCheckInSettings> {
  const teamIds = Object.keys(checkIn.teams ?? {})
  if (teamIds.length) {
    const known = new Set((await Promise.all(chunkParams(teamIds).map(part => db.select({ id: schema.teams.id }).from(schema.teams).where(and(
      inArray(schema.teams.id, part),
      eq(schema.teams.ownerType, 'operation'),
      eq(schema.teams.ownerId, operationId),
    ))))).flat().map(row => row.id))
    const unknown = teamIds.find(id => !known.has(id))
    if (unknown) throw validationError([{ path: ['checkIn', 'teams', unknown], message: 'The team must belong to the schedule\'s operation.' }], 'Unknown team')
  }
  return {
    modes: checkIn.modes,
    ...(checkIn.location ? { location: checkIn.location } : {}),
    ...(teamIds.length ? { teams: checkIn.teams } : {}),
  }
}

/**
 * Changes a schedule's name, settings, sizes or guards (not its status: see publish). The settings are checked merged
 * with the stored ones (400 `invalid_schedule_settings`). Live swaps are not touched: accepting or approving one checks
 * the settings of that moment.
 */
export async function shiftsPatchSchedule(existing: ShiftScheduleRow, patch: SchedulePatch): Promise<ShiftScheduleRow> {
  const values: Partial<typeof schema.shiftSchedules.$inferInsert> = {}
  if (patch.name !== undefined) values.name = patch.name
  if (patch.coverage !== undefined) values.coverage = patch.coverage
  if (patch.handover !== undefined) values.handover = patch.handover
  if (patch.approval !== undefined) values.approval = patch.approval
  shiftsAssertScheduleSettings({ coverage: values.coverage ?? existing.coverage, handover: values.handover ?? existing.handover })
  if (patch.minPerShift !== undefined) values.minPerShift = patch.minPerShift
  if (patch.maxPerShift !== undefined) values.maxPerShift = patch.maxPerShift
  if (patch.guards !== undefined) values.guards = cleanGuards(patch.guards)
  if (patch.checkIn !== undefined) values.checkIn = patch.checkIn ? await shiftsCleanCheckIn(existing.operationId, patch.checkIn) : null
  if (patch.autoNoShow !== undefined) values.autoNoShow = patch.autoNoShow
  if (patch.autoNoShowMinutes !== undefined) values.autoNoShowMinutes = patch.autoNoShowMinutes
  const min = values.minPerShift !== undefined ? values.minPerShift : existing.minPerShift
  const max = values.maxPerShift !== undefined ? values.maxPerShift : existing.maxPerShift
  if (min != null && max != null && max < min) throw validationError([{ path: ['maxPerShift'], message: 'The maximum must be at least the minimum.' }])
  if (!Object.keys(values).length) return existing
  const [row] = await db.update(schema.shiftSchedules).set(values).where(eq(schema.shiftSchedules.id, existing.id)).returning()
  return row!
}

/**
 * Publishes a draft schedule (a conditional write: publishing twice at once publishes once) and fires
 * `shifts:schedule:published`. Publishing a published schedule is a no-op.
 */
export async function shiftsPublishSchedule(event: H3Event, existing: ShiftScheduleRow): Promise<ShiftScheduleRow> {
  if (existing.status === 'published') return existing
  const [row] = await db.update(schema.shiftSchedules).set({ status: 'published', publishedAt: new Date() })
    .where(and(eq(schema.shiftSchedules.id, existing.id), eq(schema.shiftSchedules.status, 'draft'))).returning()
  if (!row) return getShiftScheduleOr404(existing.id)
  await shiftsFire('shifts:schedule:published', { event, schedule: toShiftScheduleDto(row, undefined, event) })
  return row
}

/** Whether any of the shifts holds a person (`assigned`, `attended` or `no_show`): history staff must not lose. */
async function shiftsHaveAttendance(shiftIds: string[]): Promise<boolean> {
  if (!shiftIds.length) return false
  for (const part of chunkParams(shiftIds)) {
    const [row] = await db.select({ id: schema.shiftAssignments.id }).from(schema.shiftAssignments)
      .where(and(inArray(schema.shiftAssignments.shiftId, part), ne(schema.shiftAssignments.status, 'cancelled'))).limit(1)
    if (row) return true
  }
  return false
}

/**
 * Removes shifts and everything hanging off them (cancelled assignments, their swaps and offers, reminders, earned perks
 * and digest claims). Every lookup and delete by a list of ids runs in chunks below D1's 100 bound parameters.
 */
async function shiftsDeleteShiftRows(shiftIds: string[]): Promise<void> {
  if (!shiftIds.length) return
  const each = async <T>(ids: string[], run: (part: string[]) => Promise<T>) => (await Promise.all(chunkParams(ids).map(run)))
  const assignmentIds = (await each(shiftIds, part => db.select({ id: schema.shiftAssignments.id }).from(schema.shiftAssignments).where(inArray(schema.shiftAssignments.shiftId, part)))).flat().map(row => row.id)
  if (assignmentIds.length) {
    const swapIds = (await each(assignmentIds, part => db.select({ id: schema.shiftSwaps.id }).from(schema.shiftSwaps).where(inArray(schema.shiftSwaps.assignmentId, part)))).flat().map(row => row.id)
    if (swapIds.length) {
      await each(swapIds, part => db.delete(schema.shiftSwapOffers).where(inArray(schema.shiftSwapOffers.swapId, part)))
      await each(swapIds, part => db.delete(schema.shiftSwaps).where(inArray(schema.shiftSwaps.id, part)))
    }
    await each(assignmentIds, part => db.delete(schema.shiftReminders).where(inArray(schema.shiftReminders.assignmentId, part)))
    await each(assignmentIds, part => db.delete(schema.shiftEarnedPerks).where(inArray(schema.shiftEarnedPerks.assignmentId, part)))
    await each(assignmentIds, part => db.delete(schema.shiftDigestItems).where(inArray(schema.shiftDigestItems.assignmentId, part)))
    await each(assignmentIds, part => db.delete(schema.shiftAssignments).where(inArray(schema.shiftAssignments.id, part)))
  }
  await each(shiftIds, part => db.delete(schema.shifts).where(inArray(schema.shifts.id, part)))
}

/** Deletes a schedule with its roles and shifts. 409 `schedule_in_use` while people are (or were) on its shifts. */
export async function shiftsDeleteSchedule(existing: ShiftScheduleRow): Promise<void> {
  const shiftIds = (await db.select({ id: schema.shifts.id }).from(schema.shifts).where(eq(schema.shifts.scheduleId, existing.id))).map(row => row.id)
  if (await shiftsHaveAttendance(shiftIds)) throw apiError(409, 'schedule_in_use', 'People are assigned to shifts of this schedule. Cancel their assignments first.')
  await shiftsDeleteShiftRows(shiftIds)
  await db.delete(schema.shiftRoles).where(eq(schema.shiftRoles.scheduleId, existing.id))
  await db.delete(schema.shiftStations).where(eq(schema.shiftStations.scheduleId, existing.id))
  await db.delete(schema.shiftSchedules).where(eq(schema.shiftSchedules.id, existing.id))
}

// --- Roles -----------------------------------------------------------------------------------

export async function shiftsListRoles(scheduleId: string) {
  const rows = await db.select().from(schema.shiftRoles).where(eq(schema.shiftRoles.scheduleId, scheduleId)).orderBy(asc(schema.shiftRoles.createdAt), asc(schema.shiftRoles.id))
  return rows.map(toShiftRoleDto)
}

/** Creates a shift role on a team of the schedule's operation; `teamRole` must be on the team kind's ladder. */
export async function shiftsCreateRole(event: H3Event, schedule: ShiftScheduleRow, input: RoleInput): Promise<ShiftRoleRow> {
  const team = await shiftsOperationTeamOr400(schedule.operationId, input.teamId)
  if (input.teamRole) await assertTeamRoleOnLadder(event, team.kind, input.teamRole, 'teamRole')
  const [row] = await db.insert(schema.shiftRoles).values({ id: newId('shr'), scheduleId: schedule.id, teamId: team.id, teamRole: input.teamRole ?? null, name: input.name }).returning()
  return row!
}

export async function shiftsPatchRole(event: H3Event, role: ShiftRoleRow, patch: RolePatch): Promise<ShiftRoleRow> {
  const values: Partial<typeof schema.shiftRoles.$inferInsert> = {}
  if (patch.name !== undefined) values.name = patch.name
  if (patch.teamRole !== undefined) {
    if (patch.teamRole) {
      const [team] = await db.select().from(schema.teams).where(eq(schema.teams.id, role.teamId)).limit(1)
      if (team) await assertTeamRoleOnLadder(event, team.kind, patch.teamRole, 'teamRole')
    }
    values.teamRole = patch.teamRole ?? null
  }
  if (!Object.keys(values).length) return role
  const [row] = await db.update(schema.shiftRoles).set(values).where(eq(schema.shiftRoles.id, role.id)).returning()
  return row!
}

/** Deletes a shift role. 409 `role_in_use` while a shift or an active assignment uses it. */
export async function shiftsDeleteRole(role: ShiftRoleRow): Promise<void> {
  const [shift] = await db.select({ id: schema.shifts.id }).from(schema.shifts).where(eq(schema.shifts.shiftRoleId, role.id)).limit(1)
  const [assignment] = await db.select({ id: schema.shiftAssignments.id }).from(schema.shiftAssignments)
    .where(and(eq(schema.shiftAssignments.shiftRoleId, role.id), ne(schema.shiftAssignments.status, 'cancelled'))).limit(1)
  if (shift || assignment) throw apiError(409, 'role_in_use', 'Shifts or assignments use this role. Change them first.')
  await db.delete(schema.shiftRoles).where(eq(schema.shiftRoles.id, role.id))
}

// --- Shifts ----------------------------------------------------------------------------------

/**
 * Creates every slot on every day as a shift of one team. Days and `HH:mm` slots are wall-clock times in the module's
 * `timeZone`; a slot that ends at or before it starts ends the next day. Fires `shifts:shift:created` per shift.
 */
export async function shiftsBulkCreate(event: H3Event, schedule: ShiftScheduleRow, input: BulkInput): Promise<ShiftDto[]> {
  const team = await shiftsOperationTeamOr400(schedule.operationId, input.teamId)
  if (input.shiftRoleId) await shiftsRoleOfOr400(schedule.id, team.id, input.shiftRoleId)
  const { timeZone } = shiftsConfig(event)
  const values = input.days.flatMap(day => input.slots.map((slot) => {
    const { startsAt, endsAt } = slotInstants(day, slot, timeZone)
    return {
      id: newId('shf'),
      scheduleId: schedule.id,
      teamId: team.id,
      shiftRoleId: input.shiftRoleId ?? null,
      startsAt,
      endsAt,
      capacity: input.capacity ?? null,
      location: input.location ?? null,
      notes: input.notes && (typeof input.notes !== 'string' || input.notes) ? input.notes : null,
    }
  }))
  await shiftsCheckLengths(schedule.operationId, values)
  const rows: ShiftRow[] = []
  for (const part of chunkParams(values, SHIFT_INSERT_ROWS)) rows.push(...await db.insert(schema.shifts).values(part).returning())
  rows.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
  const dtos = rows.map(row => toShiftDto(row, schedule))
  for (const shift of dtos) await shiftsFire('shifts:shift:created', { event, shift })
  return dtos
}

/**
 * Changes a shift and fires `shifts:shift:updated`. Moving it to another team, or changing its role, is refused (409
 * `shift_in_use`) while people hold a place on it: they were checked against the old team.
 */
export async function shiftsPatchShift(event: H3Event, entry: ShiftEntry, patch: ShiftPatch): Promise<ShiftDto> {
  const { shift, schedule } = entry
  const values: Partial<typeof schema.shifts.$inferInsert> = {}
  const teamId = patch.teamId ?? shift.teamId
  if (patch.teamId !== undefined && patch.teamId !== shift.teamId) {
    await shiftsOperationTeamOr400(schedule.operationId, patch.teamId)
    values.teamId = patch.teamId
  }
  if (patch.shiftRoleId !== undefined && patch.shiftRoleId !== shift.shiftRoleId) {
    if (patch.shiftRoleId) await shiftsRoleOfOr400(schedule.id, teamId, patch.shiftRoleId)
    values.shiftRoleId = patch.shiftRoleId ?? null
  }
  else if (values.teamId && shift.shiftRoleId) {
    // A role of the old team does not apply to the new one.
    values.shiftRoleId = null
  }
  if ((values.teamId || values.shiftRoleId !== undefined) && await shiftsHaveActive(shift.id)) {
    throw apiError(409, 'shift_in_use', 'People are assigned to this shift. Cancel their assignments before moving it to another team or role.')
  }
  const startsAt = patch.startsAt ?? shift.startsAt
  const endsAt = patch.endsAt ?? shift.endsAt
  if (endsAt.getTime() <= startsAt.getTime()) throw validationError([{ path: ['endsAt'], message: 'A shift must end after it starts.' }])
  if (startsAt.getTime() !== shift.startsAt.getTime() || endsAt.getTime() !== shift.endsAt.getTime()) {
    await shiftsCheckLengths(schedule.operationId, [{ startsAt, endsAt }])
  }
  if (patch.startsAt) values.startsAt = patch.startsAt
  if (patch.endsAt) values.endsAt = patch.endsAt
  if (patch.capacity !== undefined) values.capacity = patch.capacity
  if (patch.location !== undefined) values.location = patch.location
  if (patch.notes !== undefined) values.notes = patch.notes && (typeof patch.notes !== 'string' || patch.notes) ? patch.notes : null
  const previous = toShiftDto(shift, schedule)
  if (!Object.keys(values).length) return previous
  const [row] = await db.update(schema.shifts).set(values).where(eq(schema.shifts.id, shift.id)).returning()
  const dto = toShiftDto(row!, schedule)
  await shiftsFire('shifts:shift:updated', { event, shift: dto, previous })
  return dto
}

async function shiftsHaveActive(shiftId: string): Promise<boolean> {
  const [row] = await db.select({ id: schema.shiftAssignments.id }).from(schema.shiftAssignments)
    .where(and(eq(schema.shiftAssignments.shiftId, shiftId), inArray(schema.shiftAssignments.status, [...ACTIVE_ASSIGNMENT_STATUSES]))).limit(1)
  return !!row
}

/** Deletes a shift. 409 `shift_in_use` while people are (or were) on it. */
export async function shiftsDeleteShift(entry: ShiftEntry): Promise<void> {
  if (await shiftsHaveAttendance([entry.shift.id])) throw apiError(409, 'shift_in_use', 'People are assigned to this shift. Cancel their assignments first.')
  await shiftsDeleteShiftRows([entry.shift.id])
}

/** The shifts of a schedule (`teamId`, `from`, `to` narrow it) with their assignments; contact details only with `pii`. */
export async function shiftsScheduleShifts(schedule: ShiftScheduleRow, query: { teamId?: string, from?: Date, to?: Date }, pii: boolean): Promise<ShiftWithAssigneesDto[]> {
  const rows = await db.select().from(schema.shifts).where(and(
    eq(schema.shifts.scheduleId, schedule.id),
    query.teamId ? eq(schema.shifts.teamId, query.teamId) : undefined,
    query.from ? gte(schema.shifts.endsAt, query.from) : undefined,
    query.to ? lt(schema.shifts.startsAt, query.to) : undefined,
  )).orderBy(asc(schema.shifts.startsAt), asc(schema.shifts.id)).limit(2000)
  return shiftsWithAssignees(rows, new Map([[schedule.id, schedule]]), pii)
}

/** Shifts with their team names and assignments (cancelled ones left out). */
export async function shiftsWithAssignees(rows: ShiftRow[], schedules: Map<string, Pick<ShiftScheduleRow, 'operationId' | 'maxPerShift'>>, pii: boolean): Promise<ShiftWithAssigneesDto[]> {
  if (!rows.length) return []
  const [chunks, teams] = await Promise.all([
    Promise.all(chunkParams(rows.map(row => row.id)).map(part => db.select().from(schema.shiftAssignments).where(and(
      inArray(schema.shiftAssignments.shiftId, part),
      ne(schema.shiftAssignments.status, 'cancelled'),
    )))),
    shiftsTeamsById(rows.map(row => row.teamId)),
  ])
  const assignments = chunks.flat().sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const assignees = await shiftsAssigneeDtos(assignments, pii)
  return rows.map((row) => {
    const own = assignees.filter(item => item.shiftId === row.id)
    return {
      ...toShiftDto(row, schedules.get(row.scheduleId)!),
      teamName: (teams.get(row.teamId)?.name ?? row.teamId) as Translated,
      assignees: own,
      filled: own.filter(item => item.status === 'assigned' || item.status === 'attended').length,
    }
  })
}

/**
 * Copies the roles and shifts of another schedule into this one, the shifts moved by `offsetDays` at the same wall-clock
 * time, and its coverage, handover and approval. Assignments are not copied. A source of another operation maps its teams to this operation's teams by name;
 * teams without a match are skipped (`skippedTeamIds`). Fires `shifts:shift:created` per shift.
 */
export async function shiftsCopyFrom(event: H3Event, target: ShiftScheduleRow, sourceId: string, offsetDays: number): Promise<ShiftCopyResultDto> {
  if (sourceId === target.id) throw validationError([{ path: ['scheduleId'], message: 'Pick another schedule to copy from.' }])
  const source = await getShiftScheduleOr404(sourceId).catch(() => {
    throw validationError([{ path: ['scheduleId'], message: 'This schedule does not exist.' }], 'Unknown schedule')
  })
  const [roles, shifts] = await Promise.all([
    db.select().from(schema.shiftRoles).where(eq(schema.shiftRoles.scheduleId, source.id)).orderBy(asc(schema.shiftRoles.createdAt)),
    db.select().from(schema.shifts).where(eq(schema.shifts.scheduleId, source.id)).orderBy(asc(schema.shifts.startsAt)),
  ])

  // Source team -> target team.
  const teamMap = new Map<string, string>()
  const sourceTeamIds = [...new Set([...roles.map(role => role.teamId), ...shifts.map(shift => shift.teamId)])]
  if (source.operationId === target.operationId) {
    for (const id of sourceTeamIds) teamMap.set(id, id)
  }
  else {
    const [sourceTeams, targetTeams] = await Promise.all([
      shiftsTeamsById(sourceTeamIds),
      db.select().from(schema.teams).where(and(eq(schema.teams.ownerType, 'operation'), eq(schema.teams.ownerId, target.operationId))),
    ])
    const key = (name: unknown) => JSON.stringify(name)
    for (const [id, team] of sourceTeams) {
      const match = targetTeams.find(candidate => key(candidate.name) === key(team.name) && candidate.kind === team.kind)
        ?? targetTeams.find(candidate => key(candidate.name) === key(team.name))
      if (match) teamMap.set(id, match.id)
    }
  }
  const skippedTeamIds = sourceTeamIds.filter(id => !teamMap.has(id))

  // Check all copied times against the target operation before inserting even the first role.
  const { timeZone } = shiftsConfig(event)
  const copies = shifts.flatMap((shift) => {
    const teamId = teamMap.get(shift.teamId)
    return teamId ? [{ shift, teamId, startsAt: shiftByDays(shift.startsAt, offsetDays, timeZone), endsAt: shiftByDays(shift.endsAt, offsetDays, timeZone) }] : []
  })
  await shiftsCheckLengths(target.operationId, copies)
  const roleMap = new Map<string, string>()
  const changedRoleIds: string[] = []
  const targetTeams = await shiftsTeamsById([...teamMap.values()])
  const ladders = await loadTeamLadders(event)
  for (const role of roles) {
    const teamId = teamMap.get(role.teamId)
    if (!teamId) continue
    // The minimum team role must be on the target team kind's ladder; one that is not is dropped (anybody may hold it).
    let teamRole = role.teamRole
    const keys = ladders[targetTeams.get(teamId)?.kind ?? '']?.roles.map(item => item.key) ?? []
    if (teamRole && !keys.includes(teamRole)) {
      teamRole = null
      changedRoleIds.push(role.id)
    }
    const id = newId('shr')
    roleMap.set(role.id, id)
    await db.insert(schema.shiftRoles).values({ id, scheduleId: target.id, teamId, teamRole, name: role.name })
  }

  const values = copies.map(({ shift, teamId, startsAt, endsAt }) => ({
    id: newId('shf'),
    scheduleId: target.id,
    teamId,
    shiftRoleId: shift.shiftRoleId ? roleMap.get(shift.shiftRoleId) ?? null : null,
    startsAt,
    endsAt,
    capacity: shift.capacity,
    location: shift.location,
    notes: shift.notes,
  }))
  const created: ShiftRow[] = []
  for (const part of chunkParams(values, SHIFT_INSERT_ROWS)) created.push(...await db.insert(schema.shifts).values(part).returning())
  // The source's coverage, handover and approval come along (they are valid together already).
  const [updated] = await db.update(schema.shiftSchedules).set({ coverage: source.coverage, handover: source.handover, approval: source.approval })
    .where(eq(schema.shiftSchedules.id, target.id)).returning()
  for (const row of created) await shiftsFire('shifts:shift:created', { event, shift: toShiftDto(row, target) })
  return { schedule: toShiftScheduleDto(updated ?? target, undefined, event), roles: roleMap.size, shifts: created.length, skippedTeamIds, changedRoleIds }
}
