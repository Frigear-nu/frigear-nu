import { db, schema } from '@nuxthub/db'
import { and, eq, inArray } from 'drizzle-orm'
import { inChunks } from '@frigear-nu/module-kit/server'
import { teamsAccess } from '../../../access'
import type { MyTeamDto } from '../../../../types'

// The caller's team roles on every owner: explicit memberships first, then the mapped ones (`source`), with each
// team's name and the role's ladder label. Works for cookie sessions and tokens with `teams` / `teams:read`.
export default defineEventHandler(async (event): Promise<MyTeamDto[]> => {
  const principal = await authorize(event, teamsAccess.permissions.read)
  const grants = await resolveAllTeamRoles(event, principal.user.id)
  if (!grants.length) return []
  // In chunks: D1 binds at most 100 parameters, and a user can hold a role on more teams.
  const teamIds = [...new Set(grants.map(grant => grant.teamId))]
  const rows = await inChunks(teamIds, ids => db.select({ id: schema.teams.id, name: schema.teams.name, slug: schema.teams.slug, public: schema.teams.public })
    .from(schema.teams).where(inArray(schema.teams.id, ids)))
  const teams = new Map(rows.map(row => [row.id, row]))
  // The caller's own visibility on each public page (explicit memberships only: a mapped role has no row).
  const own = await inChunks(teamIds, ids => db.select({ teamId: schema.teamMembers.teamId, showPublicly: schema.teamMembers.showPublicly })
    .from(schema.teamMembers).where(and(eq(schema.teamMembers.userId, Number(principal.user.id)), inArray(schema.teamMembers.teamId, ids))))
  const visible = new Map(own.map(row => [row.teamId, !!row.showPublicly]))
  const ladders = await loadTeamLadders(event)
  const roleLabel = (kind: string, role: string) => ladders[kind]?.roles.find(item => item.key === role)?.label ?? role
  return grants.map((grant) => {
    const team = teams.get(grant.teamId)
    return {
      ...grant,
      name: team?.name ?? grant.teamId,
      roleLabel: roleLabel(grant.kind, grant.role),
      public: !!team?.public && !!team.slug,
      slug: team?.slug ?? null,
      section: teamsPublicSectionOf(grant.kind),
      showPublicly: grant.source === 'explicit' ? (visible.get(grant.teamId) ?? false) : null,
    }
  })
})
