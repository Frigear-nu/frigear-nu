import { defineTask } from 'nitropack/runtime'
import { removeSeed } from '../server'

// `nuxt task run db:seed:reset`: removes the demo data (rows with seed markers), last seed first.
export default defineTask({
  meta: {
    name: 'db:seed:reset',
    description: 'Remove the generated demo data (dev and preview builds only).',
  },
  async run({ payload }) {
    const step = typeof payload?.step === 'string' ? payload.step : undefined
    const result = await removeSeed(undefined, { step })
    const deleted = result.reduce((sum, table) => sum + table.deleted, 0)
    console.info(`[db:seed:reset] removed ${deleted} rows`)
    return { result }
  },
})
