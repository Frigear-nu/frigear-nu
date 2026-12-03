import type { CrewAdminSummaryDto } from '../../types'

/** A count of crew rows of one status in one operation, as the summary query groups them. */
export type CrewSummaryRow = { operationId: string | null, status: string | null, value: number }

/** The admin summary from the grouped counts: totals, and per operation the busiest (most applications) first. */
export function crewAdminSummaryOf(rows: CrewSummaryRow[]): CrewAdminSummaryDto {
  const operations = new Map<string, { id: string, applied: number, waitlisted: number }>()
  for (const row of rows) {
    if (!row.operationId || (row.status !== 'applied' && row.status !== 'waitlisted')) continue
    const entry = operations.get(row.operationId) ?? { id: row.operationId, applied: 0, waitlisted: 0 }
    entry[row.status] += Number(row.value) || 0
    operations.set(row.operationId, entry)
  }
  const list = [...operations.values()]
    .filter(entry => entry.applied || entry.waitlisted)
    .sort((a, b) => b.applied - a.applied || b.waitlisted - a.waitlisted || a.id.localeCompare(b.id))
  return {
    applied: list.reduce((sum, entry) => sum + entry.applied, 0),
    waitlisted: list.reduce((sum, entry) => sum + entry.waitlisted, 0),
    operations: list,
  }
}

/**
 * Where staff deal with the people of one status: the crew tab of the operation filtered to that status when they are
 * all in one operation, else the operations list. `undefined` without the operation admin pages.
 */
export function crewAdminSummaryLink(
  summary: CrewAdminSummaryDto,
  status: 'applied' | 'waitlisted',
  pages: { admin?: string, adminOperation?: string } | undefined,
): string | undefined {
  const matching = summary.operations.filter(entry => entry[status] > 0)
  if (matching.length === 1 && pages?.adminOperation?.includes(':id')) {
    return `${pages.adminOperation.replace(':id', encodeURIComponent(matching[0]!.id))}?tab=crew&status=${status}`
  }
  return pages?.admin
}
