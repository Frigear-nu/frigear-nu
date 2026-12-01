import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'

// Test-only: the stored membership, rule and project link rows of `?teamId=`, or the member and team link rows of
// `?projectId=`, to check the foreign key cascades.
export default defineEventHandler(async (event) => {
  const { teamId = '', projectId = '' } = getQuery(event) as { teamId?: string, projectId?: string }
  if (projectId) {
    const members = await db.select().from(schema.projectMembers).where(eq(schema.projectMembers.projectId, projectId))
    const teams = await db.select().from(schema.projectTeams).where(eq(schema.projectTeams.projectId, projectId))
    return { members: members.length, teams: teams.length }
  }
  const members = await db.select().from(schema.teamMembers).where(eq(schema.teamMembers.teamId, teamId))
  const rules = await db.select().from(schema.teamRoleMappings).where(eq(schema.teamRoleMappings.teamId, teamId))
  const projects = await db.select().from(schema.projectTeams).where(eq(schema.projectTeams.teamId, teamId))
  return { members: members.length, rules: rules.length, projects: projects.length }
})
