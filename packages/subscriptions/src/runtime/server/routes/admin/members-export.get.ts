import { db, schema } from '@nuxthub/db'
import { and, desc, eq, sql } from 'drizzle-orm'
import { isoDate, toCsv } from '@frigear-nu/module-kit/server'
import { subscriptionsAccess } from '../../../access'
import { subscriptionsMembershipRowWhere } from '../../utils/subscriptions'

export default defineEventHandler(async (event) => {
  await authorize(event, subscriptionsAccess.permissions.export)
  await authorizeUsersAdmin(event, 'list')
  // The users list's query, unknown params included: the `users:admin:list` hooks (search and filters of other modules
  // and the host) apply to the export through `usersAdminListQuery`, as they do to the list.
  const query = await getValidatedQuery(event, usersAdminListQuerySchema.parse)
  const status = query.membership ?? 'active'
  const canReadPii = await allows(event, USERS_PII_PERMISSION)
  const { where, orderBy, membership } = await usersAdminListQuery(event, { ...query, membership: status })
  const { users, subscriptions } = schema
  const forUser = eq(subscriptions.userId, users.id)
  const latestMembership = db.select({ id: subscriptions.id }).from(subscriptions)
    .where(and(forUser, subscriptionsMembershipRowWhere(status === 'expired' ? 'expired' : 'active', query.membershipPlan, membership.now)))
    .orderBy(desc(subscriptions.createdAt), desc(subscriptions.id))
    .limit(1)
  const firstMembership = db.select({ start: sql`min(${subscriptions.createdAt})` })
    .from(subscriptions).where(forUser)
  const rows = await db.select({
    user: users,
    plan: subscriptions.planKey,
    since: sql<Date>`(${firstMembership})`.mapWith(subscriptions.createdAt),
    periodStart: subscriptions.currentPeriodStart,
    periodEnd: subscriptions.currentPeriodEnd,
    endedAt: subscriptions.endedAt,
  }).from(users)
    .innerJoin(subscriptions, eq(subscriptions.id, sql<string>`(${latestMembership})`))
    .where(where)
    .orderBy(...orderBy)

  const header = ['Name', ...(canReadPii ? ['Email', 'Phone'] : []), 'Plan', 'Member since', 'Renews or expires']
  const values = await Promise.all(rows.map(async ({ user, plan, since, periodStart, periodEnd, endedAt }) => {
    const showContact = canReadPii && await allows(event, USERS_PII_PERMISSION, user)
    const memberSince = periodStart && periodStart < since ? periodStart : since
    return [
      user.name,
      ...(canReadPii ? [showContact ? user.email : null, showContact ? user.phone : null] : []),
      plan,
      isoDate(memberSince),
      isoDate(endedAt ?? periodEnd),
    ]
  }))

  // The search text stays out of the log (`searched: true` instead); `contactColumns` says whether emails and phones went out.
  await subscriptionsRecordExport(event, {
    rowCount: rows.length,
    filters: Object.fromEntries(Object.entries({
      membership: status,
      plan: query.membershipPlan,
      role: query.role,
      verified: query.verified,
      searched: query.q ? true : undefined,
    }).filter(([, value]) => value !== undefined)),
    data: { contactColumns: canReadPii },
  })
  setResponseHeaders(event, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': 'attachment; filename="members.csv"',
    'cache-control': 'no-store',
  })
  return toCsv([header, ...values])
})
