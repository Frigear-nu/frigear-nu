import { defineGrantKind } from '@frigear-nu/auth/grants'
import type { PlanGrant } from '../../../types'
import { planGrantPlans, planGrantSchema, unknownGrantPlans } from '../../utils/grants'
import { hasActiveSubscription, listSubscribedUserIds } from '../utils/subscriptions'

// The `plan` grant kind of `@frigear-nu/auth`: the users holding an entitled subscription (`active` / `trialing`, not
// ended; free memberships count) on one of the grant's plans, or on any plan for `'*'`. The same rule as the
// `subscription` role requirement and `hasActiveSubscription`.
export default defineGrantKind<PlanGrant>('plan', {
  schema: planGrantSchema,
  async matches({ user, grant }) {
    if (!user) return false
    const userId = Number(user.id)
    if (!Number.isInteger(userId)) return false
    return hasActiveSubscription(userId, { plans: planGrantPlans(grant) })
  },
  async members({ grants }) {
    // One `'*'` grant covers every other: list every subscriber once.
    if (grants.some(grant => grant.plans === '*')) return listSubscribedUserIds()
    const plans = [...new Set(grants.flatMap(grant => planGrantPlans(grant) ?? []))]
    return plans.length ? listSubscribedUserIds(plans) : []
  },
  // A plan the host has not configured would be stored and admit nobody, without a word: refuse it when it is saved.
  // Stored grants skip this (`grantsValidate`), so a record whose plan was since removed can still be edited.
  validate({ grant }) {
    const unknown = unknownGrantPlans(grant, Object.keys(useRuntimeConfig().subscriptions?.plans ?? {}))
    if (!unknown.length) return undefined
    return unknown.length === 1 ? `"${unknown[0]}" is not a plan.` : `${unknown.map(plan => `"${plan}"`).join(', ')} are not plans.`
  },
})
