import { db, schema } from '@nuxthub/db'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { conflict, inChunks, isUniqueViolation, notFound, validationError } from '@frigear-nu/module-kit/server'
import type { z } from 'zod'
import type { TeamContributionDto, TeamContributionsDto } from '../../../types'
import { newId } from '../../utils'
import type { TeamRow } from './teams'
import { findTeamById } from './teams'
import { toTeamContributionDto, toTeamContributionTeamDto } from './teams-dto'
import { teamsPublicSectionOf } from './teams-public'
import type { teamContributionInput, teamContributionPatchSchema } from './teams-schemas'

// Teams working on a project (`team_contributions`). Any team may be linked to any other, never to itself; the
// project's section only drives the wording. Deleting either team deletes the link (foreign key cascades).

export type TeamContributionRow = typeof schema.teamContributions.$inferSelect
type TeamContributionInput = z.output<typeof teamContributionInput>
type TeamContributionPatch = z.output<typeof teamContributionPatchSchema>

const DUPLICATE_MESSAGE = 'This team already works on this one.'

/** The link `id` on the project `projectTeamId`, or a 404 (also for a link of another project). */
export async function getTeamContributionOr404(projectTeamId: string, id: string): Promise<TeamContributionRow> {
  const [row] = await db.select().from(schema.teamContributions)
    .where(and(eq(schema.teamContributions.id, id), eq(schema.teamContributions.projectTeamId, projectTeamId))).limit(1)
  if (!row) throw notFound('This team does not work on this one.')
  return row
}

/** The staff DTOs of links, with both teams loaded once. */
async function toTeamContributionDtos(rows: TeamContributionRow[]): Promise<TeamContributionDto[]> {
  if (!rows.length) return []
  const ids = [...new Set(rows.flatMap(row => [row.projectTeamId, row.teamId]))]
  const teams = await inChunks(ids, part => db.select().from(schema.teams).where(inArray(schema.teams.id, part)))
  const refs = new Map(teams.map(team => [team.id, toTeamContributionTeamDto(team, teamsPublicSectionOf(team.kind))]))
  return rows
    .filter(row => refs.has(row.projectTeamId) && refs.has(row.teamId))
    .map(row => toTeamContributionDto(row, refs.get(row.projectTeamId)!, refs.get(row.teamId)!))
}

/** The teams working on `teamId` (by `sort`, then added first), and the teams it works on. */
export async function teamContributionsOf(teamId: string): Promise<TeamContributionsDto> {
  const order = [asc(schema.teamContributions.sort), asc(schema.teamContributions.createdAt)]
  const [contributors, workingOn] = await Promise.all([
    db.select().from(schema.teamContributions).where(eq(schema.teamContributions.projectTeamId, teamId)).orderBy(...order),
    db.select().from(schema.teamContributions).where(eq(schema.teamContributions.teamId, teamId)).orderBy(...order),
  ])
  return { contributors: await toTeamContributionDtos(contributors), workingOn: await toTeamContributionDtos(workingOn) }
}

/** The staff DTO of one link. */
export async function teamContributionDtoOf(row: TeamContributionRow): Promise<TeamContributionDto> {
  return (await toTeamContributionDtos([row]))[0]!
}

/**
 * Links `input.teamId` to `project`: 400 for the project itself or an unknown team, 409 when it is linked already
 * (the unique index decides between racing requests).
 */
export async function insertTeamContribution(project: TeamRow, input: TeamContributionInput): Promise<TeamContributionRow> {
  if (input.teamId === project.id) {
    throw validationError([{ path: ['teamId'], message: 'A team cannot work on itself.' }], 'Invalid team')
  }
  if (!(await findTeamById(input.teamId))) {
    throw validationError([{ path: ['teamId'], message: 'This team does not exist.' }], 'Unknown team')
  }
  const [existing] = await db.select({ id: schema.teamContributions.id }).from(schema.teamContributions)
    .where(and(eq(schema.teamContributions.projectTeamId, project.id), eq(schema.teamContributions.teamId, input.teamId))).limit(1)
  if (existing) throw conflict(DUPLICATE_MESSAGE, { field: 'teamId' })
  const [row] = await db.insert(schema.teamContributions).values({
    id: newId('tcb'),
    projectTeamId: project.id,
    teamId: input.teamId,
    note: input.note ?? null,
    sort: input.sort ?? 0,
  }).returning().catch((error: unknown) => {
    if (isUniqueViolation(error)) throw conflict(DUPLICATE_MESSAGE, { field: 'teamId' })
    throw error
  })
  return row!
}

/** Changes the note and the order; returns the stored row when nothing changed. */
export async function patchTeamContribution(existing: TeamContributionRow, patch: TeamContributionPatch): Promise<TeamContributionRow> {
  const values: Partial<typeof schema.teamContributions.$inferInsert> = {}
  if (patch.note !== undefined) values.note = patch.note ?? null
  if (patch.sort !== undefined) values.sort = patch.sort
  if (!Object.keys(values).length) return existing
  const [row] = await db.update(schema.teamContributions).set(values).where(eq(schema.teamContributions.id, existing.id)).returning()
  return row!
}
