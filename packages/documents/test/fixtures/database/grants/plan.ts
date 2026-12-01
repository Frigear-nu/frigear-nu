import { z } from 'zod'
import { defineGrantKind } from '@frigear-nu/auth/grants'
import { testPlanOf } from '../server/utils/test-state'

// Stands in for the `plan` kind of `@frigear-nu/subscriptions` (same shape): a user's plan is test state, set through
// `POST /api/test/plan`. `'*'` admits any plan; `unknown` is not a plan, so storing a grant for it is refused.
export default defineGrantKind<{ kind: 'plan', plans: '*' | string[] }>('plan', {
  schema: z.strictObject({ kind: z.literal('plan'), plans: z.union([z.literal('*'), z.array(z.string().min(1)).min(1)]) }),
  matches: ({ user, grant }) => {
    const plan = user ? testPlanOf(user.id) : undefined
    return !!plan && (grant.plans === '*' || grant.plans.includes(plan))
  },
  members: () => [],
  validate: ({ grant }) => grant.plans !== '*' && grant.plans.includes('unknown') ? '"unknown" is not a plan.' : undefined,
})
