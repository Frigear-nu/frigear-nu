import type { FormsAdminSummaryDto } from '../../types'

/** The days the admin summary counts new submissions over. */
export const FORMS_SUMMARY_DAYS = 7

/**
 * Where staff deal with failed deliveries: the form's submissions filtered to them when they are all on one form, else
 * the forms list. `undefined` without the admin pages.
 */
export function formsFailedLink(summary: Pick<FormsAdminSummaryDto, 'failedForms'>, pages: { admin?: string, adminSubmissions?: string } | undefined): string | undefined {
  if (summary.failedForms.length === 1 && pages?.adminSubmissions?.includes(':id')) {
    return `${pages.adminSubmissions.replace(':id', encodeURIComponent(summary.failedForms[0]!.id))}?deliveryStatus=failed`
  }
  return pages?.admin
}

/** How a count moved against the period before: the direction and, when there is a base, the rounded percentage. */
export function formsTrend(current: number, previous: number): { direction: 'up' | 'down' | 'flat', delta: number, percent: number | null } {
  const delta = current - previous
  return { direction: delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat', delta, percent: previous > 0 ? Math.round((delta / previous) * 100) : null }
}
