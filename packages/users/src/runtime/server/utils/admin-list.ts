import type { H3Event } from 'h3'
import { schema } from '@nuxthub/db'
import { and, eq, isNotNull, isNull, or, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { z } from 'zod'
import { likeContains, orderByQuery, pageQuery, searchContains } from '@frigear-nu/module-kit/server'
import { USER_MEDIA_OPT_OUTS, normalizeUserPeopleNumber } from '../../utils/profile'
import type { UsersMembershipFilterContext } from '../../../types'
import { usersRoleAssignments } from './roles'

export const usersAdminListQuerySchema = pageQuery({
  sort: ['id', 'name', 'email', 'role', 'createdAt', 'lastLoginAt'],
  defaultSort: 'createdAt',
  filters: {
    role: z.string().trim().min(1).max(60).optional(),
    verified: z.enum(['true', 'false']).optional(),
    membership: z.enum(['active', 'expired', 'none']).optional(),
    membershipPlan: z.string().trim().min(1).max(200).optional(),
    // Users who opted out of photos (`photo`) or of tagging (`tag`).
    mediaOptOut: z.enum(USER_MEDIA_OPT_OUTS).optional(),
  },
})

export async function usersAdminListQuery(event: H3Event, query: z.output<typeof usersAdminListQuerySchema>) {
  // Stored role assignments (`@frigear-nu/authorization`): the role filter and sort only exist with them. Default,
  // `auto` and hook roles are not stored, so they are not filterable.
  const userRoles = usersRoleAssignments()

  const conditions: (SQL | undefined)[] = []
  // The name and nickname through their folded search column (`Ø`, `Æ` and `Å` match in any case on sqlite too); emails
  // are stored lowercase. The people number is matched exactly.
  if (query.q) {
    const peopleNumber = normalizeUserPeopleNumber(query.q)
    const byPeopleNumber = peopleNumber ? eq(schema.users.peopleNumber, peopleNumber) : undefined
    conditions.push(or(searchContains(schema.users.searchText, query.q), likeContains(schema.users.email, query.q), byPeopleNumber))
  }
  if (query.mediaOptOut) conditions.push(eq(query.mediaOptOut === 'photo' ? schema.users.photoOptOut : schema.users.tagOptOut, true))
  if (query.role && userRoles) {
    conditions.push(sql`exists (select 1 from ${userRoles} where ${userRoles.userId} = ${schema.users.id} and ${userRoles.role} = ${query.role})`)
  }
  if (query.verified) {
    conditions.push(query.verified === 'true' ? isNotNull(schema.users.emailVerifiedAt) : isNull(schema.users.emailVerifiedAt))
  }
  const membership: UsersMembershipFilterContext = {
    event,
    now: new Date(),
    status: query.membership,
    plan: query.membershipPlan,
    plans: [],
  }
  await useNitroApp().hooks.callHook('users:admin:membership-filter', membership)
  if (membership.status || membership.plan) conditions.push(membership.condition ?? sql`1 = 0`)
  const where = conditions.length ? and(...conditions) : undefined

  // A user may hold several roles: sorting by role sorts by the first of their stored roles (alphabetically).
  const firstRole = userRoles
    ? sql<string | null>`(select min(${userRoles.role}) from ${userRoles} where ${userRoles.userId} = ${schema.users.id})`
    : undefined

  // `id` as a tiebreaker keeps pages stable when many rows share the sort value.
  const orderBy = orderByQuery({
    id: schema.users.id,
    name: schema.users.name,
    email: schema.users.email,
    role: firstRole,
    createdAt: schema.users.createdAt,
    lastLoginAt: schema.users.lastLoginAt,
  }, query, { tiebreaker: schema.users.id })

  return { where, orderBy, userRoles, membership }
}
