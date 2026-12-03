// `@frigear-nu/module-kit/seed/testing` (also in `@frigear-nu/module-kit/testing`): plan seeds in a unit test, with
// no Nuxt app and no database.
import { createSeedPlan } from './plan'
import type { SeedPlan, SeedPlanOptions } from './plan'
import { validateSeedPlan } from './validate'

/**
 * Resolves, plans and validates `seeds` exactly as a seed run would, without a database, and returns the plan. A
 * module's unit test passes its own seed and those it depends on, then asserts its rules on `plan.rows(table)`:
 *
 *     const plan = await planSeed({ seeds: [usersSeed, teamsSeed], config: { locales: ['en'] }, now: '2027-01-01' })
 *     expect(plan.rows(schema.teamMembers).every(row => row.role in ladder)).toBe(true)
 *
 * Throws a `SeedValidationError` listing every broken rule.
 */
export async function planSeed(options: SeedPlanOptions): Promise<SeedPlan> {
  const plan = await createSeedPlan(options)
  await validateSeedPlan(plan)
  return plan
}
