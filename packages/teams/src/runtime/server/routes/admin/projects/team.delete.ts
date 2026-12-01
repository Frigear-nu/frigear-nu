import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { noContent } from '@frigear-nu/module-kit/server'
import { teamsAccess } from '../../../../access'

// Takes a team off the project. The team and the project stay.
export default defineEventHandler(async (event) => {
  await authorize(event, teamsAccess.permissions.manage)
  const { id, linkId } = await getValidatedRouterParams(event, projectTeamParams.parse)
  const project = await getProjectOr404(id)
  await authorize(event, teamsAccess.permissions.manage, project)
  const existing = await getProjectTeamOr404(project.id, linkId)
  await db.delete(schema.projectTeams).where(eq(schema.projectTeams.id, existing.id))
  return noContent(event)
})
