import { db, schema } from '@nuxthub/db'
import { and, count, eq, gt, gte, isNull, lt, lte, or } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { orderByQuery, pageRange, paginate, searchContains } from '@frigear-nu/module-kit/server'
import type { Page } from '@frigear-nu/module-kit/server'
import { teamsAccess } from '../../../../access'
import type { AdminProjectDto } from '../../../../../types'

// Every project, filtered by owner (`ownerType`, `ownerId`; `ownerType=platform` alone lists the platform's projects)
// and status by the dates (`upcoming`: starts later, `active`: started or undated and not ended, `ended`: ended), `q`
// searching the name in every language. Ordered by `sort` by default.
export default defineEventHandler(async (event): Promise<Page<AdminProjectDto>> => {
  await authorize(event, teamsAccess.permissions.manage)
  const query = await getValidatedQuery(event, projectListQuery.parse)

  const projects = schema.projects
  const now = new Date()
  const conditions: (SQL | undefined)[] = []
  if (query.ownerType) conditions.push(eq(projects.ownerType, query.ownerType))
  if (query.ownerId) conditions.push(eq(projects.ownerId, query.ownerId))
  else if (query.ownerType === 'platform') conditions.push(isNull(projects.ownerId))
  if (query.status === 'upcoming') conditions.push(gt(projects.startsAt, now))
  if (query.status === 'active') {
    conditions.push(or(isNull(projects.startsAt), lte(projects.startsAt, now)), or(isNull(projects.endsAt), gte(projects.endsAt, now)))
  }
  if (query.status === 'ended') conditions.push(lt(projects.endsAt, now))
  // The folded search column: `Ø`, `Æ` and `Å` match in any case on sqlite too.
  if (query.q) conditions.push(searchContains(projects.searchText, query.q))
  const where = conditions.length ? and(...conditions) : undefined

  const orderBy = orderByQuery({
    sort: projects.sort,
    createdAt: projects.createdAt,
    startsAt: projects.startsAt,
  }, query, { tiebreaker: projects.createdAt })

  const { limit, offset } = pageRange(query)
  const [rows, [totals]] = await Promise.all([
    db.select().from(projects).where(where).orderBy(...orderBy).limit(limit).offset(offset),
    db.select({ total: count() }).from(projects).where(where),
  ])
  return paginate({ total: totals?.total ?? 0, query, items: await toAdminProjectDtos(event, rows) })
})
