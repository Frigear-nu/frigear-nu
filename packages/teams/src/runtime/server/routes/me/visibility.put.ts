import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { notFound } from '@frigear-nu/module-kit/server'
import { teamsAccess } from '../../../access'
import type { ProjectMemberDto, TeamMemberDto } from '../../../../types'

// The caller lists themselves on (or hides themselves from) a team's or a project's public page (`:teamId` is then a
// project id, `prj_...`). Only an explicit team membership has the switch: a role from a mapping rule is not stored,
// so there is nothing to list (404). Recorded as set by the member.
export default defineEventHandler(async (event): Promise<TeamMemberDto | ProjectMemberDto> => {
  const principal = await authorize(event, teamsAccess.permissions.read)
  const { teamId } = await getValidatedRouterParams(event, teamMeParams.parse)
  const { showPublicly } = await readValidatedBody(event, teamVisibilityInput.parse)
  const userId = Number(principal.user.id)

  // A project: the caller's own lead or member row. No record policy: the row itself is the caller's.
  if (teamId.startsWith('prj_')) {
    const project = await findProjectById(teamId)
    const existing = project ? await findProjectMemberByUser(project.id, userId) : undefined
    if (!existing) throw notFound('You are not on this project.')
    const [row] = await db.update(schema.projectMembers)
      .set({ showPublicly, showPubliclySetBy: userId, showPubliclySetAt: new Date() })
      .where(eq(schema.projectMembers.id, existing.id))
      .returning()
    return projectMemberDtoOf(row!, false)
  }

  const team = await getTeamOr404(teamId)
  await authorize(event, teamsAccess.permissions.read, team)
  const existing = await findTeamMember(team.id, userId)
  if (!existing) throw notFound('You are not a member of this team.')
  const [row] = await db.update(schema.teamMembers)
    .set({ showPublicly, showPubliclySetBy: userId, showPubliclySetAt: new Date() })
    .where(eq(schema.teamMembers.id, existing.id))
    .returning()
  return withoutTeamsEmail(await teamMemberDtoOf(row!, false))
})
