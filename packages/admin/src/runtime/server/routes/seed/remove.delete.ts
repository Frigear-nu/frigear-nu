import { getValidatedQuery } from 'h3'
import { seedAccess } from '@frigear-nu/auth/access'
import { SEED_REINDEX_STEP, assertSeedAllowed, removeSeed } from '@frigear-nu/module-kit/seed/server'
import type { AdminSeedRemoveDto } from '../../../../types'
import { adminSeedRemoveQuery, adminSeedStep, withAdminSeedErrors } from '../../seed'

// Removes the demo data by its markers, last step first: every step, or `?step=` alone (the card removes one step per
// request, in reverse order, to keep each request small). Rows the app made stay, except those a seed lists in
// `cleanup.also`. Answers the rows deleted per table (200, not 204: the card shows them).
export default defineEventHandler(async (event): Promise<AdminSeedRemoveDto> => {
  await authorize(event, seedAccess.permissions.run)
  const { step } = await getValidatedQuery(event, adminSeedRemoveQuery.parse)
  if (step) adminSeedStep(event, step)
  assertSeedAllowed(event)

  // `reindex` writes no rows of its own.
  const tables = step === SEED_REINDEX_STEP ? [] : await withAdminSeedErrors(() => removeSeed(event, { step }))
  return {
    tables: tables.map(({ table, deleted }) => ({ table, deleted })),
    deleted: tables.reduce((sum, table) => sum + table.deleted, 0),
  }
})
