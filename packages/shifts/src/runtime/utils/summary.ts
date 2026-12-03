import type { ShiftsAdminSummaryDto, ShiftsAdminSummaryOperation } from '../../types'

/** The days ahead the admin summary looks for unfilled shifts. */
export const SHIFTS_UNFILLED_DAYS = 7

/** How many people a shift needs: its capacity (its own, else the schedule's maximum), else the schedule's minimum. */
export const shiftsNeeded = (shift: { capacity: number | null }, schedule: { maxPerShift: number | null, minPerShift: number | null }): number | null =>
  shift.capacity ?? schedule.maxPerShift ?? schedule.minPerShift ?? null

/** A count of swaps of one status in one operation, as the summary query groups them. */
export type ShiftsSwapCountRow = { operationId: string, status: string, value: number }
/** One upcoming shift with how many people hold it (cancelled assignments left out). */
export type ShiftsFillRow = { operationId: string, capacity: number | null, maxPerShift: number | null, minPerShift: number | null, filled: number }

/** The admin summary from the grouped swap counts and the upcoming shifts. */
export function shiftsAdminSummaryOf(swaps: ShiftsSwapCountRow[], shifts: ShiftsFillRow[], days = SHIFTS_UNFILLED_DAYS): ShiftsAdminSummaryDto {
  const operations = new Map<string, ShiftsAdminSummaryOperation>()
  const entry = (id: string) => {
    let found = operations.get(id)
    if (!found) operations.set(id, found = { id, openSwaps: 0, pendingApproval: 0, unfilled: 0 })
    return found
  }
  for (const row of swaps) {
    const value = Number(row.value) || 0
    if (row.status === 'open' || row.status === 'offered') entry(row.operationId).openSwaps += value
    else if (row.status === 'pending_approval') entry(row.operationId).pendingApproval += value
  }
  for (const row of shifts) {
    const needed = shiftsNeeded(row, row)
    if (needed !== null && Number(row.filled) < needed) entry(row.operationId).unfilled += 1
  }
  const list = [...operations.values()]
    .filter(item => item.openSwaps || item.pendingApproval || item.unfilled)
    .sort((a, b) => (b.pendingApproval + b.unfilled) - (a.pendingApproval + a.unfilled) || b.openSwaps - a.openSwaps || a.id.localeCompare(b.id))
  const sum = (key: 'openSwaps' | 'pendingApproval' | 'unfilled') => list.reduce((total, item) => total + item[key], 0)
  return { openSwaps: sum('openSwaps'), pendingApproval: sum('pendingApproval'), unfilled: sum('unfilled'), days, operations: list }
}

/**
 * Where staff deal with one kind of count: the Shifts tab of the operation when it is the only one with some, else the
 * operations list. `undefined` without the operation admin pages.
 */
export function shiftsAdminSummaryLink(
  summary: ShiftsAdminSummaryDto,
  key: 'openSwaps' | 'pendingApproval' | 'unfilled',
  pages: { admin?: string, adminOperation?: string } | undefined,
): string | undefined {
  const matching = summary.operations.filter(item => item[key] > 0)
  if (matching.length === 1 && pages?.adminOperation?.includes(':id')) {
    return `${pages.adminOperation.replace(':id', encodeURIComponent(matching[0]!.id))}?tab=shifts`
  }
  return pages?.admin
}
