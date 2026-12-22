import type { H3Event } from 'h3'
import { db, schema } from '@nuxthub/db'
import { and, count, eq, gte, inArray, lt, ne } from 'drizzle-orm'
import type { ShiftsAdminSummaryDto } from '../../../types'
import { SHIFTS_UNFILLED_DAYS, shiftsAdminSummaryLink, shiftsAdminSummaryOf } from '../../utils/summary'

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Swap requests and the unfilled shifts of the next days, in every operation (the admin dashboard). For staff with
 * `shifts:manage`, asked without a record: the caller checks it.
 */
export async function shiftsAdminSummary(now = new Date()): Promise<ShiftsAdminSummaryDto> {
  const until = new Date(now.getTime() + SHIFTS_UNFILLED_DAYS * DAY_MS)
  const [swaps, shifts] = await Promise.all([
    db.select({ operationId: schema.shiftSchedules.operationId, status: schema.shiftSwaps.status, value: count() })
      .from(schema.shiftSwaps)
      .innerJoin(schema.shiftAssignments, eq(schema.shiftAssignments.id, schema.shiftSwaps.assignmentId))
      .innerJoin(schema.shifts, eq(schema.shifts.id, schema.shiftAssignments.shiftId))
      .innerJoin(schema.shiftSchedules, eq(schema.shiftSchedules.id, schema.shifts.scheduleId))
      .where(inArray(schema.shiftSwaps.status, ['open', 'offered', 'pending_approval']))
      .groupBy(schema.shiftSchedules.operationId, schema.shiftSwaps.status),
    db.select({
      operationId: schema.shiftSchedules.operationId,
      capacity: schema.shifts.capacity,
      maxPerShift: schema.shiftSchedules.maxPerShift,
      minPerShift: schema.shiftSchedules.minPerShift,
      filled: count(schema.shiftAssignments.id),
    })
      .from(schema.shifts)
      .innerJoin(schema.shiftSchedules, eq(schema.shiftSchedules.id, schema.shifts.scheduleId))
      .leftJoin(schema.shiftAssignments, and(eq(schema.shiftAssignments.shiftId, schema.shifts.id), ne(schema.shiftAssignments.status, 'cancelled')))
      .where(and(eq(schema.shiftSchedules.status, 'published'), gte(schema.shifts.startsAt, now), lt(schema.shifts.startsAt, until)))
      .groupBy(schema.shifts.id, schema.shiftSchedules.operationId, schema.shifts.capacity, schema.shiftSchedules.maxPerShift, schema.shiftSchedules.minPerShift),
  ])
  return shiftsAdminSummaryOf(swaps, shifts)
}

/**
 * `shiftsAdminSummary` from the server cache (the `cache` storage mount, which the host app picks): the same for every
 * caller, so one entry for everyone, kept 60 s. The caller checks `shifts:manage` first.
 */
export const cachedShiftsAdminSummary = defineCachedFunction(() => shiftsAdminSummary(), {
  name: 'shifts-admin-summary',
  maxAge: 60,
  swr: false,
  getKey: () => 'all',
})

/** `cachedShiftsAdminSummary` once per request: the dashboard's three shifts checks share it. */
export function shiftsAdminSummaryOnce(event: H3Event): Promise<ShiftsAdminSummaryDto> {
  const context = event.context as { shiftsAdminSummary?: Promise<ShiftsAdminSummaryDto> }
  return context.shiftsAdminSummary ??= cachedShiftsAdminSummary()
}

/** The link of a summary count: the operation's Shifts tab, or the operations list. */
export function shiftsAdminSummaryTo(summary: ShiftsAdminSummaryDto, key: 'openSwaps' | 'pendingApproval' | 'unfilled'): string | undefined {
  const pages = (useRuntimeConfig().public as { operations?: { pages?: { admin?: string, adminOperation?: string } } }).operations?.pages
  return shiftsAdminSummaryLink(summary, key, pages)
}
