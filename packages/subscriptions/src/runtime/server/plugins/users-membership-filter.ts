import { db, schema } from '@nuxthub/db'
import { and, asc, eq, exists, isNotNull, notExists, sql } from 'drizzle-orm'
import { subscriptionsEntitledWhere, subscriptionsMembershipRowWhere } from '../utils/subscriptions'
import { subscriptionsAccess } from '../../access'
import { subscriptionsApi } from '../../utils/api'

export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('users:admin:membership-filter', async (ctx) => {
    const subscriptions = schema.subscriptions
    const { userId, planKey } = subscriptions
    const storedPlans = await db.selectDistinct({ planKey }).from(subscriptions).where(isNotNull(planKey)).orderBy(asc(planKey))
    const plans = useRuntimeConfig().subscriptions.plans
    ctx.plans = storedPlans.flatMap(({ planKey: key }) => key ? [{ value: key, label: plans[key]?.label || key }] : [])
    if (await allows(ctx.event, subscriptionsAccess.permissions.export)) ctx.exportUrl = subscriptionsApi.admin.export
    if (!ctx.status && !ctx.plan) return

    const forUser = eq(userId, schema.users.id)
    const rows = db.select({ one: sql`1` }).from(subscriptions)
    const now = ctx.now
    const entitled = subscriptionsEntitledWhere(now)

    if (ctx.status === 'none') {
      ctx.condition = ctx.plan ? sql`1 = 0` : notExists(rows.where(forUser))
    }
    else if (ctx.status === 'expired') {
      ctx.condition = and(
        notExists(db.select({ one: sql`1` }).from(subscriptions).where(and(forUser, entitled))),
        exists(rows.where(and(forUser, subscriptionsMembershipRowWhere('expired', ctx.plan, now)))),
      )
    }
    else {
      ctx.condition = exists(rows.where(and(forUser, subscriptionsMembershipRowWhere('active', ctx.plan, now))))
    }
  })
})
