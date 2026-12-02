import { db, schema } from '@nuxthub/db'
import { and, desc, eq, sql } from 'drizzle-orm'
import { isoDate } from '@frigear-nu/module-kit/server'
import { subscriptionsAccess } from '../../../access'
import { subscriptionsMembershipRowWhere } from '../../utils/subscriptions'

function csvCell(value: string | null | undefined) {
  const text = value ?? ''
  const safe = /^[\t\r\n]|^\s*[=+\-@]/.test(text) ? `'${text}` : text
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

export default defineEventHandler(async (event) => {
  const { user: actor } = await authorize(event, subscriptionsAccess.permissions.export)
  await authorizeUsersAdmin(event, 'list')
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
    ].map(csvCell).join(',')
  }))

  console.info('[subscriptions:export]', JSON.stringify({
    userId: actor.id,
    at: new Date().toISOString(),
    filters: {
      membership: status,
      plan: query.membershipPlan,
      role: query.role,
      verified: query.verified,
      mediaOptOut: query.mediaOptOut,
      hasSearch: Boolean(query.q),
    },
    rowCount: rows.length,
    contactColumns: canReadPii,
  }))
  setResponseHeaders(event, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': 'attachment; filename="members.csv"',
    'cache-control': 'no-store',
  })
  return `\uFEFF${[header.join(','), ...values].join('\r\n')}\r\n`
})
