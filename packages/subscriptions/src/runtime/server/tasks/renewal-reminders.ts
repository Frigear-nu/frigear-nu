import { and, asc, gt, inArray, isNull, lte } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'
import { kv } from '@nuxthub/kv'
import { DEFAULT_ENTITLED_STATUSES } from '../../utils/plans'
import { dispatchMembershipEmail, membershipEmailRecipient } from '../utils/subscription-email'

const DAY_MS = 86_400_000
const BATCH_SIZE = 100

function webUrl(value: string) {
  const url = URL.parse(value)
  if (url && ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url
}

export default defineTask({
  meta: {
    name: 'subscriptions:renewal-reminders',
    description: 'Remind members before their membership renews or expires.',
  },
  async run({ payload }) {
    const config = useRuntimeConfig()
    const { plans, renewalReminder } = config.subscriptions
    const configuredPlans = new Set(Object.keys(plans))
    const days = Number(renewalReminder.days)
    const result = { sent: 0, failed: 0 }
    if (!Number.isSafeInteger(days) || days < 1) return { result }

    const serverConfig = config as typeof config & { emailTemplates?: { siteUrl?: string } }
    const publicConfig = config.public as typeof config.public & { siteUrl?: string }
    const origin = webUrl(renewalReminder.origin || serverConfig.emailTemplates?.siteUrl || publicConfig.siteUrl || '')
    const portal = webUrl(renewalReminder.portalLoginUrl)
    const membershipPath = publicConfig.subscriptions?.pages?.membership
    const pathUrl = origin && membershipPath ? URL.parse(membershipPath, origin.origin) : undefined
    const membership = pathUrl?.origin === origin?.origin ? pathUrl : undefined
    if (!membership && !portal) return { result }
    if (membership) membership.hash = 'membership-billing'

    const date = typeof payload?.now === 'string' ? Date.parse(payload.now) : NaN
    const now = new Date(Number.isFinite(date) ? date : Date.now())
    const cutoff = new Date(now.getTime() + days * DAY_MS)
    if (!Number.isFinite(cutoff.getTime())) return { result }

    const table = schema.subscriptions
    let afterId = ''
    while (true) {
      const rows = await db.select({
        id: table.id,
        userId: table.userId,
        planKey: table.planKey,
        periodEnd: table.currentPeriodEnd,
        source: table.source,
        cancelAtPeriodEnd: table.cancelAtPeriodEnd,
      }).from(table).where(and(
        gt(table.id, afterId),
        isNull(table.endedAt),
        inArray(table.status, DEFAULT_ENTITLED_STATUSES),
        gt(table.currentPeriodEnd, now),
        lte(table.currentPeriodEnd, cutoff),
      )).orderBy(asc(table.id)).limit(BATCH_SIZE)

      if (!rows.length) break
      for (const row of rows) {
        if (!row.periodEnd || (configuredPlans.size && (!row.planKey || !configuredPlans.has(row.planKey)))) continue
        const expires = row.source === 'manual' || row.cancelAtPeriodEnd
        const link = row.source === 'manual' ? membership : portal ?? membership
        if (!link) continue

        const key = `subscriptions:renewal-reminder:${row.id}:${row.periodEnd.getTime()}`
        try {
          if (await kv.has(key)) continue
          const recipient = await membershipEmailRecipient(row.userId)
          if (!recipient) continue
          const date = new Intl.DateTimeFormat(recipient.locale, { dateStyle: 'long', timeZone: 'UTC' }).format(row.periodEnd)
          const danish = recipient.locale === 'da'
          await dispatchMembershipEmail(recipient, 'subscriptions-renewal-reminder', {
            subject: expires
              ? (danish ? 'Dit medlemskab udløber snart' : 'Your membership expires soon')
              : (danish ? 'Dit medlemskab fornyes snart' : 'Your membership renews soon'),
            message: expires
              ? (danish ? `Dit medlemskab udløber den ${date}.` : `Your membership expires on ${date}.`)
              : (danish ? `Dit medlemskab fornyes automatisk den ${date}.` : `Your membership renews automatically on ${date}.`),
            action: { url: link.href, label: danish ? 'Administrer dit medlemskab' : 'Manage your membership' },
          })
          const ttl = Math.ceil((row.periodEnd.getTime() - now.getTime()) / 1000) + 2 * DAY_MS / 1000
          await kv.set(key, true, { ttl })
          result.sent++
        }
        catch {
          result.failed++
          console.error(`[@frigear-nu/subscriptions] Could not send the renewal reminder for ${row.id}.`)
        }
      }
      afterId = rows.at(-1)!.id
    }
    return { result }
  },
})
