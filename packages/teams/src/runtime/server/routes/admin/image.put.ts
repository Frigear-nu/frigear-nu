import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { idParams } from '@frigear-nu/module-kit/server'
import { teamsAccess } from '../../../access'
import type { AdminTeamDto } from '../../../../types'

// Uploads the team's image (multipart `file`: a PNG, JPEG or WebP, 415 otherwise; at most `teams.maxImageBytes`, 413
// above). The previous image is deleted once the row points at the new one; when the write fails, the new one is deleted
// instead. Only registered with `teams.imageUpload`. Answers the staff DTO.
export default defineEventHandler(async (event): Promise<AdminTeamDto> => {
  await authorize(event, teamsAccess.permissions.manage)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const existing = await getTeamOr404(id)
  await authorize(event, teamsAccess.permissions.manage, existing)
  const file = await storeTeamImage(event, existing.id)
  const [row] = await db.update(schema.teams).set({ image: file }).where(eq(schema.teams.id, existing.id)).returning()
    .catch(async (error: unknown) => {
      await deleteTeamImage(existing.id, file)
      throw error
    })
  if (existing.image && existing.image !== file) await deleteTeamImage(existing.id, existing.image)
  return toAdminTeamDtoOf(event, row!)
})
