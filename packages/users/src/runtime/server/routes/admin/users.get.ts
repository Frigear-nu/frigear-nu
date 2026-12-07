import { db, schema } from '@nuxthub/db'
import { asc, count, inArray } from 'drizzle-orm'
import { pageRange, paginate } from '@frigear-nu/module-kit/server'
import { usersAdminListQuery, usersAdminListQuerySchema } from '../../utils/admin-list'

export default defineEventHandler(async (event) => {
  // `users:list`, also for API tokens / OAuth access tokens that carry it.
  await authorizeUsersAdmin(event, 'list')

  const query = await getValidatedQuery(event, usersAdminListQuerySchema.parse)
  const { where, orderBy, userRoles, membership } = await usersAdminListQuery(event, query)
  const { limit, offset } = pageRange(query)
  const [rows, [totals]] = await Promise.all([
    db.select(usersRowColumns()).from(schema.users).where(where).orderBy(...orderBy).limit(limit).offset(offset),
    db.select({ total: count() }).from(schema.users).where(where),
  ])

  const subscriptions = await latestSubscriptions(rows.map(user => user.id))
  const rolesByUser = new Map<number, string[]>()
  if (userRoles && rows.length) {
    const assigned = await db.select({ userId: userRoles.userId, role: userRoles.role })
      .from(userRoles as never)
      .where(inArray(userRoles.userId, rows.map(user => user.id)))
      .orderBy(asc(userRoles.role)) as { userId: number, role: string }[]
    for (const { userId, role } of assigned) rolesByUser.set(userId, [...rolesByUser.get(userId) ?? [], role])
  }

  // `users:dto` adds other modules' and the host's fields (and badges) from the rows above, for the whole page at once.
  const dtos = await toAdminUserDtos(event, rows)
  return {
    ...paginate({
      total: totals?.total ?? 0,
      query,
      items: dtos.map(user => ({
        ...user,
        subscription: subscriptions.get(user.id) ?? null,
        ...(userRoles ? { roles: rolesByUser.get(user.id) ?? [] } : {}),
      })),
    }),
    hasRoles: !!userRoles,
    hasSubscriptions: !!(schema as unknown as Record<string, unknown>).subscriptions,
    membershipPlans: membership.plans,
    membershipExportUrl: membership.exportUrl,
    roles: userRoles ? usersStoredRoleOptions() : [],
  }
})
