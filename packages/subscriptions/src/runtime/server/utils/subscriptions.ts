import { db, schema } from '@nuxthub/db'
import { and, desc, eq, gt, inArray, isNotNull, isNull, lte, ne, or } from 'drizzle-orm'
import { chunkGrantParams, GRANT_PARAM_CHUNK } from '@frigear-nu/auth/grants'
import { isoDate } from '@frigear-nu/module-kit/server'
import type { MeResponse, SubscriptionDto } from '../../../types'
import { DEFAULT_ENTITLED_STATUSES, isEntitledRow } from '../../utils/plans'

/**
 * The Stripe account a subscription lives in: the `account_id` column, which only exists with dynamic Stripe accounts
 * (`stripe.settings.accounts: 'dynamic'`). `null` in static mode, for manual grants and for rows stored before it.
 */
export function subscriptionsAccountId(row: SubscriptionRow): string | null {
  return (row as SubscriptionRow & { accountId?: string | null }).accountId ?? null
}

/** Whether a row may be changed through `accountId`: always in static mode, and for rows stored without an account. */
export function subscriptionsRowInAccount(row: SubscriptionRow, accountId: string): boolean {
  const own = subscriptionsAccountId(row)
  return own === null || own === accountId
}

/** The `account_id` value to store for a subscription, or nothing in static mode (there is no column). */
export function subscriptionsAccountValues(accountId: string | undefined): { accountId?: string | null } {
  return getStripeAccountsMode() === 'dynamic' ? { accountId: accountId ?? null } : {}
}

export type HasActiveSubscriptionOptions = {
  /** Only count subscriptions on one of these plan keys. Omit for "any plan". */
  plans?: string[]
  /** Statuses that count as entitled. Defaults to `active` and `trialing`. */
  statuses?: string[]
}

type SubscriptionRow = typeof schema.subscriptions.$inferSelect

/** SQL equivalent of isEntitledRow for queries that filter before counting or paginating. */
export function subscriptionsEntitledWhere(now: Date, statuses = DEFAULT_ENTITLED_STATUSES) {
  const { status, endedAt, source, currentPeriodEnd } = schema.subscriptions
  return and(
    inArray(status, statuses),
    isNull(endedAt),
    or(ne(source, 'manual'), isNull(currentPeriodEnd), gt(currentPeriodEnd, now)),
  )
}

export function subscriptionsMembershipRowWhere(status: 'active' | 'expired', plan: string | undefined, now: Date) {
  const subscriptions = schema.subscriptions
  const condition = status === 'expired'
    ? or(isNotNull(subscriptions.endedAt), eq(subscriptions.status, 'canceled'), and(eq(subscriptions.source, 'manual'), lte(subscriptions.currentPeriodEnd, now)))
    : subscriptionsEntitledWhere(now)
  return and(condition, plan ? eq(subscriptions.planKey, plan) : undefined)
}

/** The allowlisted DTO of a subscription row: no customer ids, no internal columns. */
export function toSubscriptionDto(row: SubscriptionRow): SubscriptionDto {
  return {
    id: row.id,
    planKey: row.planKey,
    priceId: row.priceId,
    status: row.status,
    cancelAtPeriodEnd: row.cancelAtPeriodEnd,
    currentPeriodStart: isoDate(row.currentPeriodStart),
    currentPeriodEnd: isoDate(row.currentPeriodEnd),
    endedAt: isoDate(row.endedAt),
    source: row.source === 'manual' ? 'manual' : 'stripe',
  }
}

/** Every subscription row of the user, newest first, in the shape the API and MCP expose. */
export async function listUserSubscriptions(userId: number): Promise<MeResponse> {
  const rows = await db.select().from(schema.subscriptions)
    .where(eq(schema.subscriptions.userId, userId))
    .orderBy(desc(schema.subscriptions.createdAt))

  const active = rows
    .filter(row => isEntitledRow(row))
    .sort((a, b) => (b.currentPeriodEnd?.getTime() ?? 0) - (a.currentPeriodEnd?.getTime() ?? 0))[0]

  return {
    subscriptions: rows.map(toSubscriptionDto),
    activePlan: active?.planKey ?? null,
  }
}

/**
 * The user's current entitled subscription row (default statuses `active`/`trialing`, not ended), the one
 * with the latest period end when several match, or `null`.
 */
export async function getUserSubscription(userId: number, options: Pick<HasActiveSubscriptionOptions, 'statuses'> = {}) {
  const statuses = options.statuses ?? DEFAULT_ENTITLED_STATUSES
  const rows = await db.select().from(schema.subscriptions)
    .where(eq(schema.subscriptions.userId, userId))
    .orderBy(desc(schema.subscriptions.createdAt))

  const entitled = rows
    .filter(row => isEntitledRow(row, statuses))
    .sort((a, b) => (b.currentPeriodEnd?.getTime() ?? 0) - (a.currentPeriodEnd?.getTime() ?? 0))
  return entitled[0] ?? null
}

/** Whether the user holds an entitled subscription, optionally restricted to specific plans. */
export async function hasActiveSubscription(userId: number, options: HasActiveSubscriptionOptions = {}): Promise<boolean> {
  const statuses = options.statuses ?? DEFAULT_ENTITLED_STATUSES
  const rows = await db.select().from(schema.subscriptions).where(eq(schema.subscriptions.userId, userId))
  return rows.some(row =>
    isEntitledRow(row, statuses)
    && (!options.plans?.length || (row.planKey !== null && options.plans.includes(row.planKey))),
  )
}

/**
 * The ids of the users holding an entitled subscription (default statuses `active`/`trialing`, not ended, a free
 * membership not past its end date) on one of `plans`, or on any plan when `plans` is left out. Plan keys are queried
 * in chunks, under D1's 100 bound parameters. The `plan` grant kind lists its members with it.
 */
export async function listSubscribedUserIds(plans?: string[], options: Pick<HasActiveSubscriptionOptions, 'statuses'> = {}): Promise<number[]> {
  const statuses = options.statuses ?? DEFAULT_ENTITLED_STATUSES
  const columns = { userId: schema.subscriptions.userId }
  const live = subscriptionsEntitledWhere(new Date(), statuses)
  const listAll = () => db.select(columns).from(schema.subscriptions).where(live)
  const rows: Array<Awaited<ReturnType<typeof listAll>>[number]> = []
  if (plans === undefined) rows.push(...await listAll())
  // The entitlement condition binds the statuses, the source and the current time.
  else for (const chunk of chunkGrantParams([...new Set(plans)], Math.max(1, GRANT_PARAM_CHUNK - statuses.length - 2))) {
    rows.push(...await db.select(columns).from(schema.subscriptions).where(and(live, inArray(schema.subscriptions.planKey, chunk))))
  }
  return [...new Set(rows.map(row => row.userId))].sort((a, b) => a - b)
}
