import type { H3Event } from 'h3'
import { db, schema } from '@nuxthub/db'
import { and, asc, eq, isNotNull, or } from 'drizzle-orm'
import type { Column, SQL, Table } from 'drizzle-orm'
import { notFound } from '@frigear-nu/module-kit/server'
import type { PublicProjectDto, PublicProjectMemberDto, PublicProjectSummaryDto, PublicProjectTeamDto, PublicTeamDto, PublicTeamFormDto, PublicTeamMemberDto, PublicTeamProjectDto, PublicTeamSummaryDto, TeamLadderDto } from '../../../types'
import { teamKindLabelText, teamRoleRank } from '../../utils/ladders'
import { teamSectionPathOf } from '../../utils/sections'
import { toPublicProjectSummaryDto, toPublicProjectTeamDto, toPublicTeamProjectDto, toPublicTeamSummaryDto } from './teams-dto'
import type { TeamRow } from './teams'
import { findTeamBySlug } from './teams'
import type { ProjectRow } from './teams-projects'
import { findProjectBySlug } from './teams-projects'
import { loadTeamLadders, teamsLadderOption } from './teams-ladders'
import { teamMemberStatusGrants } from './teams-roles'

// The public pages' reads (`GET /api/teams/public[/:slug]`, `GET /api/projects/public[/:slug]`): no `authorize`,
// anonymous callers welcome, so every answer is an allowlist. A team or project is public when `public` is on AND it has
// a slug; anything else is the same 404 as an unknown slug. Members are listed only once they (or staff) turned
// `showPublicly` on, and team members only while their membership grants (status `null` or `active`).

type PublicTeamRow = TeamRow & { slug: string }
type PublicProjectRow = ProjectRow & { slug: string }

const isPublicTeam = (row: TeamRow | undefined): row is PublicTeamRow => !!row && !!row.public && !!row.slug
const isPublicProject = (row: ProjectRow | undefined): row is PublicProjectRow => !!row && !!row.public && !!row.slug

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

/** The public page of a team: the summary, the contact address, the published form, the listed members and the public projects it works on. */
export async function toPublicTeamDto(event: H3Event, row: PublicTeamRow): Promise<PublicTeamDto> {
  const ladders = await loadTeamLadders(event)
  const ladder = ladders[row.kind]
  const [members, form, projects] = await Promise.all([
    publicTeamMembers(event, row, ladder),
    publishedTeamForm(event, row.formRef),
    publicTeamProjects(row.id),
  ])
  return {
    ...toPublicTeamSummaryDto(row, teamKindLabelText(ladder, row.kind), teamsPublicSectionOf(row.kind)),
    contactEmail: row.contactEmail ?? null,
    form,
    members,
    projects,
  }
}

/** The public projects a team works on (a project that is not public, or has no slug, is left out). By `sort`, then added first. */
async function publicTeamProjects(teamId: string): Promise<PublicTeamProjectDto[]> {
  const links = schema.projectTeams
  const rows = await db.select({ project: schema.projects, note: links.note })
    .from(links)
    .innerJoin(schema.projects, eq(schema.projects.id, links.projectId))
    .where(and(eq(links.teamId, teamId), eq(schema.projects.public, true), isNotNull(schema.projects.slug)))
    .orderBy(asc(links.sort), asc(links.createdAt))
  return rows
    .filter((item): item is typeof item & { project: PublicProjectRow } => isPublicProject(item.project))
    .map(({ project, note }) => toPublicTeamProjectDto(project, note))
}

/** The public projects, by `sort`, then created first. */
export async function listPublicProjects(): Promise<PublicProjectSummaryDto[]> {
  const rows = await db.select().from(schema.projects)
    .where(and(eq(schema.projects.public, true), isNotNull(schema.projects.slug)))
    .orderBy(asc(schema.projects.sort), asc(schema.projects.createdAt))
  return rows.filter(isPublicProject).map(toPublicProjectSummaryDto)
}

/** The public project with this slug, or a 404 (also for a project that exists but is not public). */
export async function getPublicProjectOr404(slug: string): Promise<PublicProjectRow> {
  const row = await findProjectBySlug(slug)
  if (!isPublicProject(row)) throw notFound('Project not found.')
  return row
}

/** The public page of a project: the summary, the contact address, the published form, the listed leads and members and the public teams on it. */
export async function toPublicProjectDto(event: H3Event, row: PublicProjectRow): Promise<PublicProjectDto> {
  const [members, form, teams] = await Promise.all([
    publicProjectMembers(event, row.id),
    publishedTeamForm(event, row.formRef),
    publicProjectTeams(event, row.id),
  ])
  return { ...toPublicProjectSummaryDto(row), content: row.content ?? null, contactEmail: row.contactEmail ?? null, form, members, teams }
}

/** The public teams working on a project (a team that is not public, or has no slug, is left out). By `sort`, then added first. */
async function publicProjectTeams(event: H3Event, projectId: string): Promise<PublicProjectTeamDto[]> {
  const links = schema.projectTeams
  const rows = await db.select({ team: schema.teams, note: links.note })
    .from(links)
    .innerJoin(schema.teams, eq(schema.teams.id, links.teamId))
    .where(and(eq(links.projectId, projectId), eq(schema.teams.public, true), isNotNull(schema.teams.slug)))
    .orderBy(asc(links.sort), asc(links.createdAt))
  if (!rows.length) return []
  const ladders = await loadTeamLadders(event)
  return rows
    .filter((item): item is typeof item & { team: PublicTeamRow } => isPublicTeam(item.team))
    .map(({ team, note }) => toPublicProjectTeamDto(team, teamKindLabelText(ladders[team.kind], team.kind), teamsPublicSectionOf(team.kind), note))
}

/** The project's leads and members who chose to be listed: name, avatar and role, after `teams:public:members`. Leads first, then by name. */
async function publicProjectMembers(event: H3Event, projectId: string): Promise<PublicProjectMemberDto[]> {
  const rows = await db.select({ userId: schema.projectMembers.userId, role: schema.projectMembers.role })
    .from(schema.projectMembers)
    .where(and(eq(schema.projectMembers.projectId, projectId), eq(schema.projectMembers.showPublicly, true)))
  if (!rows.length) return []
  const refs = await loadUserRefs(rows.map(row => row.userId), { event })
  const listed = rows.flatMap(row => refs.has(row.userId) ? [{ row, user: refs.get(row.userId)! }] : [])
  const members = listed.map(({ row, user }): PublicProjectMemberDto => ({
    name: user.name ?? null,
    avatar: user.avatar ?? null,
    role: row.role === 'lead' ? 'lead' : 'member',
  }))
  await useNitroApp().hooks.callHook('teams:public:members', { event, kind: 'project', members, users: listed.map(item => item.user) })
  return members
    .sort((a, b) => (b.role === 'lead' ? 1 : 0) - (a.role === 'lead' ? 1 : 0) || (a.name ?? '').localeCompare(b.name ?? ''))
}

/**
 * The members who chose to be listed (`showPublicly`), whose membership grants: their name, their avatar and their
 * role's label, after `teams:public:members`. Highest role first, then by name. No ids, no emails.
 */
async function publicTeamMembers(event: H3Event, team: PublicTeamRow, ladder: TeamLadderDto | undefined): Promise<PublicTeamMemberDto[]> {
  const rows = (await db.select({ userId: schema.teamMembers.userId, role: schema.teamMembers.role, status: schema.teamMembers.status })
    .from(schema.teamMembers)
    .where(and(eq(schema.teamMembers.teamId, team.id), eq(schema.teamMembers.showPublicly, true))))
    .filter(row => teamMemberStatusGrants(row.status))
  if (!rows.length) return []
  const refs = await loadUserRefs(rows.map(row => row.userId), { event })
  const keys = ladder?.roles.map(role => role.key) ?? []
  const listed = rows.flatMap(row => refs.has(row.userId) ? [{ row, user: refs.get(row.userId)! }] : [])
  const members = listed.map(({ row, user }): PublicTeamMemberDto => ({
    name: user.name ?? null,
    avatar: user.avatar ?? null,
    roleLabel: ladder?.roles.find(role => role.key === row.role)?.label ?? row.role,
  }))
  await useNitroApp().hooks.callHook('teams:public:members', { event, kind: 'team', members, users: listed.map(item => item.user) })
  return listed
    .map((item, i) => ({ rank: teamRoleRank(keys, item.row.role), dto: members[i]! }))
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
