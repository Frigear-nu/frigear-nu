import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { noContent } from '@frigear-nu/module-kit/server'
import { teamsAccess } from '../../../access'

// Removes a team from the teams working on this one. Both teams stay.
export default defineEventHandler(async (event) => {
  await authorize(event, teamsAccess.permissions.manage)
  const { id, contributionId } = await getValidatedRouterParams(event, teamContributionParams.parse)
  const project = await getTeamOr404(id)
  await authorize(event, teamsAccess.permissions.manage, project)
  const existing = await getTeamContributionOr404(project.id, contributionId)
  await db.delete(schema.teamContributions).where(eq(schema.teamContributions.id, existing.id))
  return noContent(event)
})
