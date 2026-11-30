import type { schema } from '@nuxthub/db'
import { isoDate } from '@frigear-nu/module-kit/server'
import type { AdminTeamDto, PublicTeamLinkDto, PublicTeamSummaryDto, TeamContributionDto, TeamContributionTeamDto, TeamDto, TeamMemberDto, TeamRoleMappingDto, TeamRoleMatch, Translated } from '../../../types'
import { teamsApi } from '../../utils/api'

type TeamRow = typeof schema.teams.$inferSelect
type TeamMemberRow = typeof schema.teamMembers.$inferSelect
type TeamMappingRow = typeof schema.teamRoleMappings.$inferSelect
type TeamContributionRow = typeof schema.teamContributions.$inferSelect

/** What anybody who may read the team sees: an allowlist of the row's fields. */
export function toTeamDto(row: TeamRow): TeamDto {
  return {
    id: row.id,
    ownerType: row.ownerType,
    ownerId: row.ownerId ?? null,
    parentId: row.parentId ?? null,
    kind: row.kind,
    name: row.name,
    description: row.description ?? null,
    capacity: row.capacity ?? null,
    sort: row.sort,
    slug: row.slug ?? null,
    public: !!row.public,
    image: teamImageUrl(row),
    contactEmail: row.contactEmail ?? null,
    formRef: row.formRef ?? null,
    startsAt: row.startsAt ? isoDate(row.startsAt) : null,
    endsAt: row.endsAt ? isoDate(row.endsAt) : null,
  }
}

/** The URL of the team's uploaded image (`GET /api/teams/images/:teamId/:file`), or `null`. */
export function teamImageUrl(row: Pick<TeamRow, 'id' | 'image'>): string | null {
  return row.image ? teamsApi.image(row.id, row.image) : null
}

/** A team on the public list: an allowlist without ids, owner or contact details. */
export function toPublicTeamSummaryDto(row: TeamRow & { slug: string }, kindLabel: Translated, section: string): PublicTeamSummaryDto {
  return {
    slug: row.slug,
    section,
    kind: row.kind,
    kindLabel,
    name: row.name,
    description: row.description ?? null,
    image: teamImageUrl(row),
    startsAt: row.startsAt ? isoDate(row.startsAt) : null,
    endsAt: row.endsAt ? isoDate(row.endsAt) : null,
  }
}

/** The staff view: the public one plus the owner's label, the explicit member count and the audit dates. */
export function toAdminTeamDto(row: TeamRow, extra: { ownerLabel: Translated | null, memberCount: number }): AdminTeamDto {
  return {
    ...toTeamDto(row),
    ownerLabel: extra.ownerLabel,
    memberCount: extra.memberCount,
    createdAt: isoDate(row.createdAt),
    updatedAt: isoDate(row.updatedAt),
  }
}

/** The user fields a member row shows; `email` is only copied when `pii` is set. */
export type TeamMemberUser = { name: string | null, email: string | null, avatar: string | null } | null | undefined

/** An explicit membership. The email is only in the DTO with `pii` (the caller holds `teams:pii`). `setter` is the user who last set `showPublicly`. */
export function toTeamMemberDto(row: TeamMemberRow, user: TeamMemberUser, pii: boolean, setter?: { name: string | null } | null): TeamMemberDto {
  return {
    id: row.id,
    teamId: row.teamId,
    userId: row.userId,
    name: user?.name ?? null,
    avatar: user?.avatar ?? null,
    ...(pii ? { email: user?.email ?? null } : {}),
    role: row.role,
    status: row.status ?? null,
    source: 'explicit',
    addedAt: isoDate(row.createdAt),
    showPublicly: !!row.showPublicly,
    showPubliclySetBy: row.showPubliclySetBy
      ? { userId: row.showPubliclySetBy, name: setter?.name ?? null, self: row.showPubliclySetBy === row.userId }
      : null,
    showPubliclySetAt: row.showPubliclySetAt ? isoDate(row.showPubliclySetAt) : null,
  }
}

/** A mapped membership: resolved from a rule, never stored, so it has no id, status or date. */
export function toMappedTeamMemberDto(teamId: string, userId: number, role: string, user: TeamMemberUser, pii: boolean): TeamMemberDto {
  return {
    id: null,
    teamId,
    userId,
    name: user?.name ?? null,
    avatar: user?.avatar ?? null,
    ...(pii ? { email: user?.email ?? null } : {}),
    role,
    status: null,
    source: 'mapped',
    addedAt: null,
    showPublicly: false,
    showPubliclySetBy: null,
    showPubliclySetAt: null,
  }
}

export function toTeamRoleMappingDto(row: TeamMappingRow): TeamRoleMappingDto {
  return {
    id: row.id,
    ownerType: row.ownerType,
    ownerId: row.ownerId ?? null,
    teamId: row.teamId ?? null,
    match: row.match as TeamRoleMatch,
    teamRole: row.teamRole,
    priority: row.priority,
    createdAt: isoDate(row.createdAt),
    updatedAt: isoDate(row.updatedAt),
  }
}

/** A team on either side of a contribution, for staff: `section` is the public section path of its kind. */
export function toTeamContributionTeamDto(row: TeamRow, section: string): TeamContributionTeamDto {
  return { id: row.id, name: row.name, kind: row.kind, slug: row.slug ?? null, public: !!row.public, section }
}

/** A team working on a project, with both teams. */
export function toTeamContributionDto(row: TeamContributionRow, project: TeamContributionTeamDto, team: TeamContributionTeamDto): TeamContributionDto {
  return {
    id: row.id,
    projectTeamId: row.projectTeamId,
    teamId: row.teamId,
    note: row.note ?? null,
    sort: row.sort,
    project,
    team,
    createdAt: isoDate(row.createdAt),
    updatedAt: isoDate(row.updatedAt),
  }
}

/** A public team linked to another one's public page: an allowlist without ids. */
export function toPublicTeamLinkDto(row: TeamRow & { slug: string }, kindLabel: Translated, section: string, note: Translated | null | undefined): PublicTeamLinkDto {
  return {
    slug: row.slug,
    section,
    kindLabel,
    name: row.name,
    image: teamImageUrl(row),
    note: note ?? null,
  }
}
