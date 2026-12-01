// In-memory state of the test fixture, shared by its grant kinds and its test routes.

/** user id -> the plan of their active subscription, for the fixture's `plan` grant kind. */
const plans = ((globalThis as { __documentsTestPlans?: Map<string, string> }).__documentsTestPlans ??= new Map())

export function testSetPlan(userId: string | number, plan: string | null) {
  if (plan) plans.set(String(userId), plan)
  else plans.delete(String(userId))
}

export const testPlanOf = (userId: string | number): string | undefined => plans.get(String(userId))
