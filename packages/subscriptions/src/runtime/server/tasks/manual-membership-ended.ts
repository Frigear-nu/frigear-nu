import { and, asc, eq, gt, isNull, lte, or } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'
import { sendMembershipStatusEmail } from '../utils/membership-status-email'

const LOOKBACK_MS = 3 * 86_400_000
const BATCH_SIZE = 100

export default defineTask({
  meta: {
    name: 'subscriptions:manual-membership-ended',
    description: 'Notify members whose free membership expired or was revoked.',
  },
  async run({ payload }) {
    const config = useRuntimeConfig()
    if (!config.subscriptions.membershipStatusEmails) return { result: { failures: 0 } }
    const plans = config.subscriptions.plans
    const restrictPlans = Object.keys(plans).length > 0
    const time = typeof payload?.now === 'string' ? Date.parse(payload.now) : NaN
    const now = new Date(Number.isFinite(time) ? time : Date.now())
    // Cover a missed daily run without emailing members about old historical grants on rollout.
    const since = new Date(now.getTime() - LOOKBACK_MS)
    const table = schema.subscriptions
    let afterId = ''
    let failures = 0
    while (true) {
      const recent = await db.select({ id: table.id, userId: table.userId, planKey: table.planKey }).from(table)
        .where(and(
          eq(table.source, 'manual'),
          gt(table.id, afterId),
          or(
            and(gt(table.endedAt, since), lte(table.endedAt, now)),
            and(isNull(table.endedAt), gt(table.currentPeriodEnd, since), lte(table.currentPeriodEnd, now)),
          ),
        )).orderBy(asc(table.id)).limit(BATCH_SIZE)
      if (!recent.length) break
      for (const row of recent) {
        if (restrictPlans && (!row.planKey || !Object.hasOwn(plans, row.planKey))) continue
        try {
          await sendMembershipStatusEmail(row.userId, 'ended', row.id, config, now)
        }
        catch {
          failures++
          console.error(`[@frigear-nu/subscriptions] Could not send the end notice for ${row.id}.`)
        }
      }
      afterId = recent.at(-1)!.id
    }
    return { result: { failures } }
  },
})
