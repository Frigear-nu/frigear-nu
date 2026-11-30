import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { idParams } from '@frigear-nu/module-kit/server'
import { teamsAccess } from '../../../access'
import type { AdminTeamDto } from '../../../../types'

// Removes the team's image (the file too). Answers the staff DTO, so the form can show the change.
export default defineEventHandler(async (event): Promise<AdminTeamDto> => {
  await authorize(event, teamsAccess.permissions.manage)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const existing = await getTeamOr404(id)
  await authorize(event, teamsAccess.permissions.manage, existing)
  if (!existing.image) return toAdminTeamDtoOf(event, existing)
  const [row] = await db.update(schema.teams).set({ image: null }).where(eq(schema.teams.id, existing.id)).returning()
  await deleteTeamImage(existing.id, existing.image)
  return toAdminTeamDtoOf(event, row!)
})
