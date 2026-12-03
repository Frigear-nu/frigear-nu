import { defineTask } from 'nitropack/runtime'
import { SEED_REINDEX_STEP, assertSeedAllowed, listSeedSteps, removeSeed, runSeedStep } from '../server'
import type { SeedRunStepResult } from '../server'
import { startOfUtcDay } from '../plan'
import type { SeedSize } from '../types'

interface SeedTaskPayload {
  seed?: number | string
  size?: SeedSize
  now?: string
  /** Remove the demo data first. */
  reset?: boolean | string
  /** Run one step only. */
  step?: string
}

// `nuxt task run db:seed --payload '{"seed":1,"size":"demo","now":"2026-11-23","reset":true}'`: every step in order,
// then the search reindex. Logs counts, the seed, `now` and the persona emails, never the password.
export default defineTask({
  meta: {
    name: 'db:seed',
    description: 'Write the generated demo data (dev and preview builds only).',
  },
  async run({ payload }) {
    const input = (payload ?? {}) as SeedTaskPayload
    assertSeedAllowed()
    const options = {
      seed: input.seed === undefined || input.seed === '' ? 1 : Number(input.seed),
      size: input.size,
      now: input.now || startOfUtcDay(),
    }
    if (input.reset === true || input.reset === 'true') await removeSeed()

    const steps = input.step ? [input.step] : listSeedSteps().map(step => step.name)
    const results: SeedRunStepResult[] = []
    for (const step of steps) results.push(await runSeedStep(undefined, step, options))

    const last = results[results.length - 1]
    if (last) {
      const written = results.reduce((sum, result) => sum + result.tables.reduce((total, table) => total + table.inserted, 0), 0)
      console.info(`[db:seed] seed ${last.seed}, size ${last.size}, now ${last.now}: ${written} rows written`)
      for (const result of results.filter(result => result.step === SEED_REINDEX_STEP)) {
        for (const index of result.reindex ?? []) console.info(`[db:seed] reindex ${index.table}: updated ${index.updated}`)
      }
      for (const login of last.logins) console.info(`[db:seed] login ${login.key}: ${login.email}`)
    }
    return { result: results }
  },
})
