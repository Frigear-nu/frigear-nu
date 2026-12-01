import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { idParams } from '@frigear-nu/module-kit/server'
import { teamsAccess } from '../../../../access'
import type { AdminProjectDto } from '../../../../../types'

// Removes the project's image (the file too). Answers the staff DTO, so the form can show the change.
export default defineEventHandler(async (event): Promise<AdminProjectDto> => {
  await authorize(event, teamsAccess.permissions.manage)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const existing = await getProjectOr404(id)
  await authorize(event, teamsAccess.permissions.manage, existing)
  if (!existing.image) return toAdminProjectDtoOf(event, existing)
  const [row] = await db.update(schema.projects).set({ image: null }).where(eq(schema.projects.id, existing.id)).returning()
  await deleteTeamImage(existing.id, existing.image)
  return toAdminProjectDtoOf(event, row!)
})
