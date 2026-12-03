// Shared by the demo data routes (`routes/seed/*`), registered only in builds that get the seed. Not a `server/utils`
// file: nothing here is auto-imported into the app.
import type { H3Event } from 'h3'
import { z } from 'zod'
import { apiError, isoDate } from '@frigear-nu/module-kit/server'
import { listSeedSteps } from '@frigear-nu/module-kit/seed/server'
import type { SeedRunStepResult, SeedStatus, SeedStepInfo } from '@frigear-nu/module-kit/seed/server'
import type { AdminSeedStatusDto, AdminSeedStepResultDto } from '../../types'

export { toAdminSeedError, withAdminSeedErrors } from './seed-errors'

/** The options every step of a run shares: the status query and the body of a step. */
export const adminSeedRunInput = z.object({
  seed: z.coerce.number().int().min(1).max(1_000_000).optional(),
  size: z.enum(['small', 'demo']).optional(),
  // A day: the card passes the day it was opened to every step, so the rows match whenever a step runs.
  now: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'An ISO date (YYYY-MM-DD).').optional(),
})

/** `DELETE /api/admin/seed?step=`: one step, or every step. */
export const adminSeedRemoveQuery = z.object({
  step: z.string().trim().min(1).optional(),
})

/** The step of that name, or a 404 `seed_step_not_found`. Reads no database. */
export function adminSeedStep(event: H3Event, name: string): SeedStepInfo {
  const step = listSeedSteps(event).find(candidate => candidate.name === name)
  if (!step) throw apiError(404, 'seed_step_not_found', `There is no demo data step "${name}".`)
  return step
}

/** The seed password and where it came from, or `undefined` when neither `FRIGEAR_SEED_PASSWORD` nor `NUXT_APP_SECRET` is set. */
export async function adminSeedPassword(): Promise<{ password: string, derived: boolean } | undefined> {
  try {
    return await authSeedPassword()
  }
  catch {
    return undefined
  }
}

export function toAdminSeedStatusDto(status: SeedStatus, password: { password: string, derived: boolean } | undefined): AdminSeedStatusDto {
  return {
    allowed: status.allowed,
    reason: status.reason ?? null,
    seed: status.seed,
    size: status.size,
    now: isoDate(status.now),
    steps: status.steps.map(step => ({
      name: step.name,
      kind: step.kind,
      dependsOn: [...step.dependsOn],
      tables: [...step.tables],
      state: step.state,
      planned: step.planned,
      present: step.present,
    })),
    skipped: status.skipped.map(({ name, reason }) => ({ name, reason })),
    rows: status.steps.reduce((sum, step) => sum + step.present, 0),
    logins: status.logins.map(({ key, email }) => ({ key, email })),
    // Whether there is one and where it came from; never the password itself.
    password: { configured: !!password, derived: !!password?.derived },
  }
}

export function toAdminSeedStepResultDto(result: SeedRunStepResult, password: string | null): AdminSeedStepResultDto {
  return {
    step: result.step,
    seed: result.seed,
    size: result.size,
    now: isoDate(result.now),
    tables: result.tables.map(({ table, planned, inserted, existing }) => ({ table, planned, inserted, existing })),
    reindex: result.reindex ? result.reindex.map(({ table, scanned, updated }) => ({ table, scanned, updated })) : null,
    logins: result.logins.map(({ key, email }) => ({ key, email })),
    password,
  }
}
