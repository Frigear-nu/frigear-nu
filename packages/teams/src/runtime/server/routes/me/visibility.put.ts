import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { notFound } from '@frigear-nu/module-kit/server'
import { teamsAccess } from '../../../access'
import type { TeamMemberDto } from '../../../../types'

// The caller lists themselves on (or hides themselves from) a team's public page. Only an explicit membership has the
// switch: a role from a mapping rule is not stored, so there is nothing to list (404). Recorded as set by the member.
export default defineEventHandler(async (event): Promise<TeamMemberDto> => {
  const principal = await authorize(event, teamsAccess.permissions.read)
  const { teamId } = await getValidatedRouterParams(event, teamMeParams.parse)
  const { showPublicly } = await readValidatedBody(event, teamVisibilityInput.parse)
  const team = await getTeamOr404(teamId)
  await authorize(event, teamsAccess.permissions.read, team)
  const userId = Number(principal.user.id)
  const existing = await findTeamMember(team.id, userId)
  if (!existing) throw notFound('You are not a member of this team.')
  const [row] = await db.update(schema.teamMembers)
    .set({ showPublicly, showPubliclySetBy: userId, showPubliclySetAt: new Date() })
    .where(eq(schema.teamMembers.id, existing.id))
    .returning()
  return withoutTeamsEmail(await teamMemberDtoOf(row!, false))
})
