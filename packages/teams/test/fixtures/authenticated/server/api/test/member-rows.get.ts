import { db, schema } from '@nuxthub/db'
import { eq, or } from 'drizzle-orm'

// Test-only: the stored membership, rule and contribution rows of `?teamId=`, to check the foreign key cascades.
export default defineEventHandler(async (event) => {
  const { teamId = '' } = getQuery(event) as { teamId?: string }
  const members = await db.select().from(schema.teamMembers).where(eq(schema.teamMembers.teamId, teamId))
  const rules = await db.select().from(schema.teamRoleMappings).where(eq(schema.teamRoleMappings.teamId, teamId))
  const contributions = await db.select().from(schema.teamContributions)
    .where(or(eq(schema.teamContributions.teamId, teamId), eq(schema.teamContributions.projectTeamId, teamId)))
  return { members: members.length, rules: rules.length, contributions: contributions.length }
})
