// The `plan` grant kind's shape, framework free: the server kind, the `<GrantsEditor>` field and tests share it.
import { z } from 'zod'
import type { PlanGrant } from '../../types'

/** The most plans one `plan` grant may name. */
export const PLAN_GRANT_MAX_PLANS = 50

/**
 * A `plan` grant: `{ kind: 'plan', plans: '*' }` for anyone with a membership on any plan, or
 * `{ kind: 'plan', plans: ['member', 'patron'] }` for one of those plans (at least one plan key).
 */
export const planGrantSchema: z.ZodType<PlanGrant> = z.strictObject({
  kind: z.literal('plan'),
  plans: z.union([
    z.literal('*'),
    z.array(z.string().trim().min(1).max(64)).min(1).max(PLAN_GRANT_MAX_PLANS),
  ]),
})

/** The plan keys a grant names, or `undefined` for any plan (`'*'`). */
export function planGrantPlans(grant: PlanGrant): string[] | undefined {
  return grant.plans === '*' ? undefined : [...new Set(grant.plans)]
}

/** The plan keys of the grant that are not among `configured` (none for `'*'`). */
export function unknownGrantPlans(grant: PlanGrant, configured: Iterable<string>): string[] {
  const known = new Set(configured)
  return (planGrantPlans(grant) ?? []).filter(plan => !known.has(plan))
}
