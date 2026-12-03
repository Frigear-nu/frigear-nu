import { getValidatedQuery } from 'h3'
import { seedAccess } from '@frigear-nu/auth/access'
import { seedStatus } from '@frigear-nu/module-kit/seed/server'
import type { AdminSeedStatusDto } from '../../../../types'
import { adminSeedPassword, adminSeedRunInput, toAdminSeedStatusDto, withAdminSeedErrors } from '../../seed'

// The demo data card: the steps in run order, which of them are written, the persona logins and whether the password
// is derived (then the users step answers it once). Answers `allowed: false` with the reason where seeding is refused.
export default defineEventHandler(async (event): Promise<AdminSeedStatusDto> => {
  await authorize(event, seedAccess.permissions.run)
  const query = await getValidatedQuery(event, adminSeedRunInput.parse)
  const status = await withAdminSeedErrors(() => seedStatus(event, query))
  return toAdminSeedStatusDto(status, await adminSeedPassword())
})
