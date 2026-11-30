import type { H3Event } from 'h3'
import { db, schema } from '@nuxthub/db'
import { and, asc, eq, isNotNull, or } from 'drizzle-orm'
import type { Column, SQL, Table } from 'drizzle-orm'
import { notFound } from '@frigear-nu/module-kit/server'
import type { PublicTeamDto, PublicTeamFormDto, PublicTeamLinkDto, PublicTeamMemberDto, PublicTeamSummaryDto, TeamLadderDto } from '../../../types'
import { teamKindLabelText, teamRoleRank } from '../../utils/ladders'
import { teamSectionPathOf } from '../../utils/sections'
import { toPublicTeamLinkDto, toPublicTeamSummaryDto } from './teams-dto'
import type { TeamRow } from './teams'
import { findTeamBySlug } from './teams'
import { loadTeamLadders, teamsLadderOption } from './teams-ladders'
import { teamMemberStatusGrants } from './teams-roles'

// The public pages' reads (`GET /api/teams/public`, `GET /api/teams/public/:slug`): no `authorize`, anonymous callers
// welcome, so every answer is an allowlist. A team is public when `public` is on AND it has a slug; anything else is the
// same 404 as an unknown slug. Members are listed only once they (or staff) turned `showPublicly` on, and only while
// their membership grants (status `null` or `active`).

type PublicTeamRow = TeamRow & { slug: string }

const isPublicTeam = (row: TeamRow | undefined): row is PublicTeamRow => !!row && !!row.public && !!row.slug

/**
 * The section path of a team's kind: the module option's ladder decides (a kind only stored by an admin, or without a
 * `section`, is in the default `teams` section).
 */
export function teamsPublicSectionOf(kind: string): string {
  return teamSectionPathOf(teamsLadderOption(), kind)
}

/** The public teams, by `sort`, then created first; only those of one section with `section`. */
export async function listPublicTeams(event: H3Event, section?: string): Promise<PublicTeamSummaryDto[]> {
  const rows = await db.select().from(schema.teams)
    .where(and(eq(schema.teams.public, true), isNotNull(schema.teams.slug)))
    .orderBy(asc(schema.teams.sort), asc(schema.teams.createdAt))
  const ladders = await loadTeamLadders(event)
  return rows.filter(isPublicTeam)
    .map(row => ({ row, path: teamsPublicSectionOf(row.kind) }))
    .filter(item => !section || item.path === section)
    .map(({ row, path }) => toPublicTeamSummaryDto(row, teamKindLabelText(ladders[row.kind], row.kind), path))
}

/** The public team with this slug, or a 404 (also for a team that exists but is not public). */
export async function getPublicTeamOr404(slug: string): Promise<PublicTeamRow> {
  const row = await findTeamBySlug(slug)
  if (!isPublicTeam(row)) throw notFound('Team not found.')
  return row
}

/** The public page of a team: the summary, the contact address, the published form, the listed members and the linked public teams. */
export async function toPublicTeamDto(event: H3Event, row: PublicTeamRow): Promise<PublicTeamDto> {
  const ladders = await loadTeamLadders(event)
  const ladder = ladders[row.kind]
  const [members, form, contributors, workingOn] = await Promise.all([
    publicTeamMembers(row, ladder),
    publishedTeamForm(event, row.formRef),
    publicTeamLinks(row.id, 'contributors', ladders),
    publicTeamLinks(row.id, 'workingOn', ladders),
  ])
  return {
    ...toPublicTeamSummaryDto(row, teamKindLabelText(ladder, row.kind), teamsPublicSectionOf(row.kind)),
    contactEmail: row.contactEmail ?? null,
    form,
    members,
    contributors,
    workingOn,
  }
}

/**
 * The public teams linked to a team (`team_contributions`): those working on it (`contributors`), or those it works on
 * (`workingOn`). A linked team that is not public (or has no slug) is left out. By `sort`, then added first.
 */
async function publicTeamLinks(teamId: string, direction: 'contributors' | 'workingOn', ladders: Record<string, TeamLadderDto>): Promise<PublicTeamLinkDto[]> {
  const links = schema.teamContributions
  const [own, other] = direction === 'contributors' ? [links.projectTeamId, links.teamId] : [links.teamId, links.projectTeamId]
  const rows = await db.select({ team: schema.teams, note: links.note })
    .from(links)
    .innerJoin(schema.teams, eq(schema.teams.id, other))
    .where(and(eq(own, teamId), eq(schema.teams.public, true), isNotNull(schema.teams.slug)))
    .orderBy(asc(links.sort), asc(links.createdAt))
  return rows
    .filter((item): item is typeof item & { team: PublicTeamRow } => isPublicTeam(item.team))
    .map(({ team, note }) => toPublicTeamLinkDto(team, teamKindLabelText(ladders[team.kind], team.kind), teamsPublicSectionOf(team.kind), note))
}

/**
 * The members who chose to be listed (`showPublicly`), whose membership grants: their name, their avatar (none when they
 * opted out of photos) and their role's label. Highest role first, then by name. No ids, no emails.
 */
async function publicTeamMembers(team: PublicTeamRow, ladder: TeamLadderDto | undefined): Promise<PublicTeamMemberDto[]> {
  const rows = (await db.select({ userId: schema.teamMembers.userId, role: schema.teamMembers.role, status: schema.teamMembers.status })
    .from(schema.teamMembers)
    .where(and(eq(schema.teamMembers.teamId, team.id), eq(schema.teamMembers.showPublicly, true))))
    .filter(row => teamMemberStatusGrants(row.status))
  if (!rows.length) return []
  const users = await loadUserRefs(rows.map(row => row.userId))
  const keys = ladder?.roles.map(role => role.key) ?? []
  return rows
    .filter(row => users.has(row.userId))
    .map((row) => {
      const user = users.get(row.userId)!
      const dto: PublicTeamMemberDto = {
        name: user.name ?? null,
        avatar: user.photoOptOut ? null : (user.avatar ?? null),
        roleLabel: ladder?.roles.find(role => role.key === row.role)?.label ?? row.role,
      }
      return { rank: teamRoleRank(keys, row.role), dto }
    })
    .sort((a, b) => b.rank - a.rank || (a.dto.name ?? '').localeCompare(b.dto.name ?? ''))
    .map(item => item.dto)
}

type FormsTable = Table & { id: Column, slug: Column, name: Column, status: Column }
type FormLookup = {
  select: (fields: Record<string, Column>) => {
    from: (table: Table) => {
      where: (condition: SQL | undefined) => { limit: (count: number) => Promise<Array<{ slug: string, name: string, status: string }>> }
    }
  }
}

/**
 * The form `formRef` names (an id or a slug of `@frigear-nu/forms`) when forms is installed and the form is
 * published; `null` otherwise. Never throws: a missing module, table or form only leaves the page without "Apply".
 */
export async function publishedTeamForm(event: H3Event, formRef: string | null | undefined): Promise<PublicTeamFormDto | null> {
  if (!formRef) return null
  const config = useRuntimeConfig(event).public.teams as { forms?: boolean } | undefined
  if (!config?.forms) return null
  const forms = (schema as Record<string, unknown>).forms as FormsTable | undefined
  if (!forms) return null
  try {
    const [form] = await (db as unknown as FormLookup).select({ slug: forms.slug, name: forms.name, status: forms.status })
      .from(forms).where(or(eq(forms.id, formRef), eq(forms.slug, formRef))).limit(1)
    return form && form.status === 'published' ? { slug: form.slug, name: form.name } : null
  }
  catch (error) {
    console.error('[teams] the form of a team could not be looked up; the page shows no "Apply"', error)
    return null
  }
}
