import { getValidatedRouterParams, readValidatedBody } from 'h3'
import { seedAccess } from '@frigear-nu/auth/access'
import { apiError, idParams } from '@frigear-nu/module-kit/server'
import { assertSeedAllowed, runSeedStep } from '@frigear-nu/module-kit/seed/server'
import type { AdminSeedStepResultDto } from '../../../../types'
import { adminSeedPassword, adminSeedRunInput, adminSeedStep, toAdminSeedStepResultDto, withAdminSeedErrors } from '../../seed'

// Runs one step of a demo data run (the card calls the steps of `GET /api/admin/seed` in order, `reindex` last, with the
// same body). Rows already there are skipped, so a step that failed can be run again. The step that writes the users
// answers the shared password once, when it was derived from `NUXT_APP_SECRET`.
export default defineEventHandler(async (event): Promise<AdminSeedStepResultDto> => {
  await authorize(event, seedAccess.permissions.run)
  const { step: name } = await getValidatedRouterParams(event, idParams('step').parse)
  const body = await readValidatedBody(event, body => adminSeedRunInput.parse(body ?? {}))
  const step = adminSeedStep(event, name)
  assertSeedAllowed(event)

  // Checked before planning: without a password the users step would fail deep inside auth's seed.
  const writesUsers = step.tables.includes('users')
  const password = writesUsers ? await adminSeedPassword() : undefined
  if (writesUsers && !password) {
    throw apiError(501, 'seed_password_missing', 'Set FRIGEAR_SEED_PASSWORD, or NUXT_APP_SECRET to derive a password, before seeding the demo logins.')
  }

  const result = await withAdminSeedErrors(() => runSeedStep(event, step.name, body))
  return toAdminSeedStepResultDto(result, password?.derived ? password.password : null)
})
