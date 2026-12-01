import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { teamsAccess } from '../../../../access'
import type { ProjectMemberDto } from '../../../../../types'

// Changes a lead's or member's role, and/or whether they are listed on the project's public page (recorded as set by
// the caller, so the admin list can tell it from the member's own choice).
export default defineEventHandler(async (event): Promise<ProjectMemberDto> => {
  const principal = await authorize(event, teamsAccess.permissions.manage)
  const { id, memberId } = await getValidatedRouterParams(event, projectMemberParams.parse)
  const patch = await readValidatedBody(event, projectMemberPatchSchema.parse)
  const project = await getProjectOr404(id)
  await authorize(event, teamsAccess.permissions.manage, project)
  const existing = await getProjectMemberOr404(project.id, memberId)
  const values: Partial<typeof schema.projectMembers.$inferInsert> = {}
  if (patch.role !== undefined && patch.role !== existing.role) values.role = patch.role
  if (patch.showPublicly !== undefined && patch.showPublicly !== !!existing.showPublicly) {
    values.showPublicly = patch.showPublicly
    values.showPubliclySetBy = Number(principal.user.id)
    values.showPubliclySetAt = new Date()
  }
  const row = Object.keys(values).length
    ? (await db.update(schema.projectMembers).set(values).where(eq(schema.projectMembers.id, existing.id)).returning())[0]!
    : existing
  return projectMemberDtoOf(row, await allows(event, teamsAccess.permissions.pii))
})
