import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { noContent } from '@frigear-nu/module-kit/server'
import { teamsAccess } from '../../../../access'

// Removes a lead or member from the project. Their team memberships stay.
export default defineEventHandler(async (event) => {
  await authorize(event, teamsAccess.permissions.manage)
  const { id, memberId } = await getValidatedRouterParams(event, projectMemberParams.parse)
  const project = await getProjectOr404(id)
  await authorize(event, teamsAccess.permissions.manage, project)
  const existing = await getProjectMemberOr404(project.id, memberId)
  await db.delete(schema.projectMembers).where(eq(schema.projectMembers.id, existing.id))
  return noContent(event)
})
