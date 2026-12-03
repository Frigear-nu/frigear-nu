import type { H3Event } from 'h3'
import { db, schema } from '@nuxthub/db'
import { and, count, eq, inArray } from 'drizzle-orm'
import type { CrewAdminSummaryDto } from '../../../types'
import { crewAdminSummaryLink, crewAdminSummaryOf } from '../../utils/summary'

/**
 * Applications to decide on and people on a waiting list, in every operation (the admin dashboard). For staff with
 * `crew:manage`, which has no record policy: the caller checks it.
 */
export async function crewAdminSummary(): Promise<CrewAdminSummaryDto> {
  const rows = await db.select({ operationId: schema.teams.ownerId, status: schema.teamMembers.crewStatus, value: count() })
    .from(schema.teamMembers)
    .innerJoin(schema.teams, eq(schema.teams.id, schema.teamMembers.teamId))
    .where(and(eq(schema.teams.ownerType, 'operation'), inArray(schema.teamMembers.crewStatus, ['applied', 'waitlisted'])))
    .groupBy(schema.teams.ownerId, schema.teamMembers.crewStatus)
  return crewAdminSummaryOf(rows)
}

/** `crewAdminSummary` once per request: the dashboard's two crew checks share it. */
export function crewAdminSummaryOnce(event: H3Event): Promise<CrewAdminSummaryDto> {
  const context = event.context as { crewAdminSummary?: Promise<CrewAdminSummaryDto> }
  return context.crewAdminSummary ??= crewAdminSummary()
}

/** The link of a summary count: the operation's crew tab filtered to `status`, or the operations list. */
export function crewAdminSummaryTo(summary: CrewAdminSummaryDto, status: 'applied' | 'waitlisted'): string | undefined {
  const pages = (useRuntimeConfig().public as { operations?: { pages?: { admin?: string, adminOperation?: string } } }).operations?.pages
  return crewAdminSummaryLink(summary, status, pages)
}
