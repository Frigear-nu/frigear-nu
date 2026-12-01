import type { H3Event } from 'h3'
import { db, schema } from '@nuxthub/db'
import { and, asc, count, eq, inArray } from 'drizzle-orm'
import { conflict, inChunks, isUniqueViolation, notFound, validationError } from '@frigear-nu/module-kit/server'
import type { z } from 'zod'
import type { AdminProjectDto, ProjectMemberDto, ProjectMemberRole, ProjectSeed, ProjectTeamDto, TeamOwner } from '../../../types'
import { newId } from '../../utils'
import { TEAM_SLUG_PATTERN, isReservedTeamSlug } from '../../utils/slug'
import { assertTeamsOwner, findTeamById, teamsOwnerKey, teamsOwnerLabels } from './teams'
import { toAdminProjectDto, toProjectMemberDto, toProjectRefDto, toProjectTeamDto, toProjectTeamRefDto } from './teams-dto'
import { teamsPublicSectionOf } from './teams-public'
import { teamSearchText } from './teams-search'
import type { projectInput, projectPatchSchema, projectTeamInput, projectTeamPatchSchema } from './teams-schemas'

// Projects (`projects`): something several teams work on, led by its project leads. A project is not a team: it has
// its own leads and members (`project_members`) and the teams working on it (`project_teams`, managed on the project).
// Deleting a project deletes its members and links; deleting a team deletes its links (foreign key cascades).

export type ProjectRow = typeof schema.projects.$inferSelect
export type ProjectMemberRow = typeof schema.projectMembers.$inferSelect
export type ProjectTeamRow = typeof schema.projectTeams.$inferSelect
type ProjectInput = z.output<typeof projectInput>
type ProjectPatch = z.output<typeof projectPatchSchema>
type ProjectTeamInput = z.output<typeof projectTeamInput>
type ProjectTeamPatch = z.output<typeof projectTeamPatchSchema>

const SLUG_TAKEN = 'A project with this URL name already exists.'
const TEAM_LINKED = 'This team already works on the project.'
const MEMBER_EXISTS = 'This person is on the project already.'

/** The row with this id, or `undefined`. */
export async function findProjectById(id: string): Promise<ProjectRow | undefined> {
  const [row] = await db.select().from(schema.projects).where(eq(schema.projects.id, id)).limit(1)
  return row
}

/** The row with this public URL name, or `undefined`. */
export async function findProjectBySlug(slug: string): Promise<ProjectRow | undefined> {
  const [row] = await db.select().from(schema.projects).where(eq(schema.projects.slug, slug)).limit(1)
  return row
}

/** The row with this id, or a 404. */
export async function getProjectOr404(id: string): Promise<ProjectRow> {
  const row = await findProjectById(id)
  if (!row) throw notFound('Project not found.')
  return row
}

/** 409 (`conflict`, `field: slug`) when another project already uses `slug`. */
async function assertProjectSlugFree(slug: string | null | undefined, exceptId?: string): Promise<void> {
  if (!slug) return
  const taken = await findProjectBySlug(slug)
  if (taken && taken.id !== exceptId) throw conflict(SLUG_TAKEN, { field: 'slug' })
}

/** Two requests can pass the slug pre-check together: the unique index decides, and the loser gets the same 409. */
function rethrowProjectSlugConflict(error: unknown): never {
  if (isUniqueViolation(error)) throw conflict(SLUG_TAKEN, { field: 'slug' })
  throw error
}

/** 400 on `endsAt` when the end is before the start (after a partial update merged both). */
function assertProjectDates(startsAt: Date | null | undefined, endsAt: Date | null | undefined): void {
  if (startsAt && endsAt && endsAt < startsAt) {
    throw validationError([{ path: ['endsAt'], message: 'The end cannot be before the start.' }], 'Invalid dates')
  }
}

/** The staff DTOs of rows, with their owners' labels and the member and team counts. */
export async function toAdminProjectDtos(event: H3Event, rows: ProjectRow[]): Promise<AdminProjectDto[]> {
  if (!rows.length) return []
  const ids = rows.map(row => row.id)
  const [labels, members, teams] = await Promise.all([
    teamsOwnerLabels(event, rows.map(row => ({ ownerType: row.ownerType, ownerId: row.ownerId ?? null }))),
    inChunks(ids, part => db.select({ projectId: schema.projectMembers.projectId, total: count() }).from(schema.projectMembers)
      .where(inArray(schema.projectMembers.projectId, part)).groupBy(schema.projectMembers.projectId)),
    inChunks(ids, part => db.select({ projectId: schema.projectTeams.projectId, total: count() }).from(schema.projectTeams)
      .where(inArray(schema.projectTeams.projectId, part)).groupBy(schema.projectTeams.projectId)),
  ])
  const memberCounts = new Map(members.map(row => [row.projectId, Number(row.total)]))
  const teamCounts = new Map(teams.map(row => [row.projectId, Number(row.total)]))
  return rows.map(row => toAdminProjectDto(row, {
    ownerLabel: labels.get(teamsOwnerKey({ ownerType: row.ownerType, ownerId: row.ownerId ?? null })) ?? null,
    memberCount: memberCounts.get(row.id) ?? 0,
    teamCount: teamCounts.get(row.id) ?? 0,
  }))
}

/** The staff DTO of one row. */
export async function toAdminProjectDtoOf(event: H3Event, row: ProjectRow): Promise<AdminProjectDto> {
  return (await toAdminProjectDtos(event, [row]))[0]!
}

/** Inserts a project after the owner and slug checks. */
export async function createProjectRow(event: H3Event, input: ProjectInput): Promise<ProjectRow> {
  const owner: TeamOwner = { ownerType: input.ownerType, ownerId: input.ownerId ?? null }
  await assertTeamsOwner(event, owner)
  await assertProjectSlugFree(input.slug)
  const [row] = await db.insert(schema.projects).values({
    id: newId('prj'),
    ownerType: owner.ownerType,
    ownerId: owner.ownerId,
    name: input.name,
    searchText: teamSearchText(input.name),
    description: input.description ?? null,
    content: input.content ?? null,
    sort: input.sort ?? 0,
    slug: input.slug ?? null,
    public: input.public ?? false,
    contactEmail: input.contactEmail ?? null,
    formRef: input.formRef ?? null,
    startsAt: input.startsAt ?? null,
    endsAt: input.endsAt ?? null,
  }).returning().catch(rethrowProjectSlugConflict)
  return row!
}

/** Applies a partial update; returns the updated row (the stored one when nothing changed). */
export async function patchProjectRow(existing: ProjectRow, patch: ProjectPatch): Promise<ProjectRow> {
  const values: Partial<typeof schema.projects.$inferInsert> = {}
  if (patch.name !== undefined) {
    values.name = patch.name
    values.searchText = teamSearchText(patch.name)
  }
  if (patch.description !== undefined) values.description = patch.description ?? null
  if (patch.content !== undefined) values.content = patch.content ?? null
  if (patch.sort !== undefined) values.sort = patch.sort
  if (patch.slug !== undefined && (patch.slug ?? null) !== (existing.slug ?? null)) {
    await assertProjectSlugFree(patch.slug, existing.id)
    values.slug = patch.slug ?? null
  }
  if (patch.public !== undefined) values.public = patch.public
  if (patch.contactEmail !== undefined) values.contactEmail = patch.contactEmail ?? null
  if (patch.formRef !== undefined) values.formRef = patch.formRef ?? null
  if (patch.startsAt !== undefined) values.startsAt = patch.startsAt ?? null
  if (patch.endsAt !== undefined) values.endsAt = patch.endsAt ?? null
  assertProjectDates(
    patch.startsAt !== undefined ? patch.startsAt : existing.startsAt,
    patch.endsAt !== undefined ? patch.endsAt : existing.endsAt,
  )
  if (!Object.keys(values).length) return existing
  const [row] = await db.update(schema.projects).set(values).where(eq(schema.projects.id, existing.id)).returning().catch(rethrowProjectSlugConflict)
  return row!
}

/** Deletes a project: its leads, members and team links go with it (`onDelete: 'cascade'`). The teams stay. */
export async function deleteProjectRow(id: string): Promise<void> {
  await db.delete(schema.projects).where(eq(schema.projects.id, id))
}

// --- Leads and members ---------------------------------------------------------------------

/** The member `memberId` of the project `projectId`, or a 404 (also for a member of another project). */
export async function getProjectMemberOr404(projectId: string, memberId: string): Promise<ProjectMemberRow> {
  const [row] = await db.select().from(schema.projectMembers)
    .where(and(eq(schema.projectMembers.id, memberId), eq(schema.projectMembers.projectId, projectId))).limit(1)
  if (!row) throw notFound('This person is not on the project.')
  return row
}

/** The caller's own membership of a project, or `undefined`. */
export async function findProjectMemberByUser(projectId: string, userId: number): Promise<ProjectMemberRow | undefined> {
  const [row] = await db.select().from(schema.projectMembers)
    .where(and(eq(schema.projectMembers.projectId, projectId), eq(schema.projectMembers.userId, userId))).limit(1)
  return row
}

const memberRank = (role: string) => (role === 'lead' ? 1 : 0)

/** The DTOs of membership rows, leads first, then by name; the users are loaded once. */
async function toProjectMemberDtos(rows: ProjectMemberRow[], pii: boolean): Promise<ProjectMemberDto[]> {
  if (!rows.length) return []
  const users = await loadUserRefs(rows.flatMap(row => [row.userId, row.showPubliclySetBy]))
  return rows
    .map(row => toProjectMemberDto(row, users.get(row.userId), pii, row.showPubliclySetBy ? users.get(row.showPubliclySetBy) : null))
    .sort((a, b) => memberRank(b.role) - memberRank(a.role) || (a.name ?? '').localeCompare(b.name ?? ''))
}

/** The leads and members of a project, leads first. The email only with `pii`. */
export async function projectMembersOf(projectId: string, pii: boolean): Promise<ProjectMemberDto[]> {
  const rows = await db.select().from(schema.projectMembers).where(eq(schema.projectMembers.projectId, projectId))
  return toProjectMemberDtos(rows, pii)
}

/** The DTO of one membership row. */
export async function projectMemberDtoOf(row: ProjectMemberRow, pii: boolean): Promise<ProjectMemberDto> {
  return (await toProjectMemberDtos([row], pii))[0]!
}

/** Adds a lead or member; 409 when the user is on the project already (the unique index decides between racing requests). */
export async function insertProjectMemberRow(values: { projectId: string, userId: number, role: ProjectMemberRole, addedBy: number | null }): Promise<ProjectMemberRow> {
  if (await findProjectMemberByUser(values.projectId, values.userId)) throw conflict(MEMBER_EXISTS, { field: 'userId' })
  const [row] = await db.insert(schema.projectMembers).values({ id: newId('prm'), ...values }).returning().catch((error: unknown) => {
    if (isUniqueViolation(error)) throw conflict(MEMBER_EXISTS, { field: 'userId' })
    throw error
  })
  return row!
}

// --- Teams on a project ---------------------------------------------------------------------

/** The link `linkId` on the project `projectId`, or a 404 (also for a link of another project). */
export async function getProjectTeamOr404(projectId: string, linkId: string): Promise<ProjectTeamRow> {
  const [row] = await db.select().from(schema.projectTeams)
    .where(and(eq(schema.projectTeams.id, linkId), eq(schema.projectTeams.projectId, projectId))).limit(1)
  if (!row) throw notFound('This team does not work on the project.')
  return row
}

/** The staff DTOs of links, with both sides loaded once. */
async function toProjectTeamDtos(rows: ProjectTeamRow[]): Promise<ProjectTeamDto[]> {
  if (!rows.length) return []
  const projectIds = [...new Set(rows.map(row => row.projectId))]
  const teamIds = [...new Set(rows.map(row => row.teamId))]
  const [projects, teams] = await Promise.all([
    inChunks(projectIds, part => db.select().from(schema.projects).where(inArray(schema.projects.id, part))),
    inChunks(teamIds, part => db.select().from(schema.teams).where(inArray(schema.teams.id, part))),
  ])
  const projectRefs = new Map(projects.map(project => [project.id, toProjectRefDto(project)]))
  const teamRefs = new Map(teams.map(team => [team.id, toProjectTeamRefDto(team, teamsPublicSectionOf(team.kind))]))
  return rows
    .filter(row => projectRefs.has(row.projectId) && teamRefs.has(row.teamId))
    .map(row => toProjectTeamDto(row, projectRefs.get(row.projectId)!, teamRefs.get(row.teamId)!))
}

const linkOrder = [asc(schema.projectTeams.sort), asc(schema.projectTeams.createdAt)]

/** The teams working on a project, by `sort`, then added first. */
export async function projectTeamsOf(projectId: string): Promise<ProjectTeamDto[]> {
  return toProjectTeamDtos(await db.select().from(schema.projectTeams).where(eq(schema.projectTeams.projectId, projectId)).orderBy(...linkOrder))
}

/** The projects a team works on (read-only on the team page), by `sort`, then added first. */
export async function teamProjectsOf(teamId: string): Promise<ProjectTeamDto[]> {
  return toProjectTeamDtos(await db.select().from(schema.projectTeams).where(eq(schema.projectTeams.teamId, teamId)).orderBy(...linkOrder))
}

/** The staff DTO of one link. */
export async function projectTeamDtoOf(row: ProjectTeamRow): Promise<ProjectTeamDto> {
  return (await toProjectTeamDtos([row]))[0]!
}

/** Links `input.teamId` to `project`: 400 for an unknown team, 409 when it is linked already. */
export async function insertProjectTeam(project: ProjectRow, input: ProjectTeamInput): Promise<ProjectTeamRow> {
  if (!(await findTeamById(input.teamId))) {
    throw validationError([{ path: ['teamId'], message: 'This team does not exist.' }], 'Unknown team')
  }
  const [existing] = await db.select({ id: schema.projectTeams.id }).from(schema.projectTeams)
    .where(and(eq(schema.projectTeams.projectId, project.id), eq(schema.projectTeams.teamId, input.teamId))).limit(1)
  if (existing) throw conflict(TEAM_LINKED, { field: 'teamId' })
  const [row] = await db.insert(schema.projectTeams).values({
    id: newId('ptm'),
    projectId: project.id,
    teamId: input.teamId,
    note: input.note ?? null,
    sort: input.sort ?? 0,
  }).returning().catch((error: unknown) => {
    if (isUniqueViolation(error)) throw conflict(TEAM_LINKED, { field: 'teamId' })
    throw error
  })
  return row!
}

/** Changes the note and the order; returns the stored row when nothing changed. */
export async function patchProjectTeam(existing: ProjectTeamRow, patch: ProjectTeamPatch): Promise<ProjectTeamRow> {
  const values: Partial<typeof schema.projectTeams.$inferInsert> = {}
  if (patch.note !== undefined) values.note = patch.note ?? null
  if (patch.sort !== undefined) values.sort = patch.sort
  if (!Object.keys(values).length) return existing
  const [row] = await db.update(schema.projectTeams).set(values).where(eq(schema.projectTeams.id, existing.id)).returning()
  return row!
}

// --- Seed ------------------------------------------------------------------------------------

const seedDate = (value: string | null | undefined): Date | null => {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

/**
 * Inserts the `teams.seed.projects` whose slug no project has yet. Never updates anything, so staff edits are safe. A
 * project with an invalid or reserved slug is skipped with a warning. Returns the slugs inserted and skipped.
 */
export async function seedProjects(projects: ProjectSeed[]): Promise<{ inserted: string[], skipped: string[] }> {
  if (!projects.length) return { inserted: [], skipped: [] }
  const valid = projects.filter((project) => {
    if (TEAM_SLUG_PATTERN.test(project.slug) && !isReservedTeamSlug(project.slug)) return true
    console.warn(`[teams] seed: "${project.slug}" is not a valid URL name for a project; skipped`)
    return false
  })
  const existing = valid.length
    ? await db.select({ slug: schema.projects.slug }).from(schema.projects).where(inArray(schema.projects.slug, valid.map(project => project.slug)))
    : []
  const taken = new Set(existing.map(row => row.slug))
  const inserted: string[] = []
  for (const project of valid) {
    if (taken.has(project.slug)) continue
    const ownerType = project.ownerType ?? 'platform'
    await db.insert(schema.projects).values({
      id: newId('prj'),
      ownerType,
      ownerId: ownerType === 'platform' ? null : (project.ownerId ?? null),
      name: project.name,
      searchText: teamSearchText(project.name),
      description: project.description ?? null,
      slug: project.slug,
      public: project.public ?? false,
      contactEmail: project.contactEmail ?? null,
      formRef: project.formRef ?? null,
      startsAt: seedDate(project.startsAt),
      endsAt: seedDate(project.endsAt),
    }).onConflictDoNothing()
    inserted.push(project.slug)
    taken.add(project.slug)
  }
  return { inserted, skipped: projects.map(project => project.slug).filter(slug => !inserted.includes(slug)) }
}
