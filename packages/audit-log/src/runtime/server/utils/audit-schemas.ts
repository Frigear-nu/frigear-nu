import { z } from 'zod'
import { pageQuery } from '@frigear-nu/module-kit/server'
import { AUDIT_KINDS } from '../../utils/kinds'

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 24 * 60 * 60 * 1000

/** An ISO date (`2026-12-01`) or date-time; a bare date is midnight UTC. */
const isoDateParam = z.string().trim().max(40).refine(value => !Number.isNaN(Date.parse(value)), { message: 'Expected an ISO date' })

/** The filters of the list and the export, which match the same rows. */
export const auditFilters = {
  kind: z.enum(AUDIT_KINDS).optional(),
  module: z.string().trim().min(1).max(64).optional(),
  action: z.string().trim().min(1).max(128).optional(),
  actorId: z.string().trim().min(1).max(64).optional(),
  /** From this moment on (inclusive). */
  from: isoDateParam.optional(),
  /** Up to this moment; a bare date includes the whole day. */
  to: isoDateParam.optional(),
}

/** `GET /api/admin/audit`: newest first, 50 a page. */
export const auditListQuery = pageQuery({
  sort: ['createdAt'],
  defaultPageSize: 50,
  filters: auditFilters,
})

/** `GET /api/admin/audit/export`: the list's filters and search, no page. */
export const auditExportQuery = z.object({
  q: z.string().trim().max(200).optional(),
  ...auditFilters,
})

export type AuditFilterQuery = z.infer<typeof auditExportQuery>

/** The bounds of `from` / `to` as dates: `to` as an exclusive end (the next day for a bare date). */
export function auditDateRange(query: { from?: string, to?: string }): { from?: Date, before?: Date } {
  const from = query.from ? new Date(query.from) : undefined
  const before = query.to
    ? new Date(new Date(query.to).getTime() + (DATE_ONLY.test(query.to) ? DAY_MS : 1))
    : undefined
  return { from, before }
}
