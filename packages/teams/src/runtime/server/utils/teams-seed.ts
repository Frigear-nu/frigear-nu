import { db, schema } from '@nuxthub/db'
import { inArray } from 'drizzle-orm'
import type { ProjectSeed, TeamSeed } from '../../../types'
import { newId } from '../../utils'
import { DEFAULT_TEAM_KIND } from '../../utils/ladders'
import { TEAM_SLUG_PATTERN, isReservedTeamSlug } from '../../utils/slug'
import { teamSearchText } from './teams-search'
import { teamsLadderOption } from './teams-ladders'
import { seedProjects } from './teams-projects'

const seedDate = (value: string | null | undefined): Date | null => {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

/**
 * Inserts the `teams.seed` teams whose slug no team has yet. Never updates anything, so staff edits are safe. A team
 * with an invalid or reserved slug, or a kind with no ladder in the module option, is skipped with a warning. Returns
 * the slugs inserted and skipped.
 */
export async function seedTeams(teams: TeamSeed[]): Promise<{ inserted: string[], skipped: string[] }> {
  if (!teams.length) return { inserted: [], skipped: [] }
  const kinds = teamsLadderOption()
  const valid = teams.filter((team) => {
    const kind = team.kind ?? DEFAULT_TEAM_KIND
    if (!TEAM_SLUG_PATTERN.test(team.slug) || isReservedTeamSlug(team.slug)) {
      console.warn(`[teams] seed: "${team.slug}" is not a valid URL name; skipped`)
      return false
    }
    if (!kinds[kind]) {
      console.warn(`[teams] seed: there is no ladder for the kind "${kind}" of "${team.slug}"; skipped`)
      return false
    }
    return true
  })
  const existing = valid.length
    ? await db.select({ slug: schema.teams.slug }).from(schema.teams).where(inArray(schema.teams.slug, valid.map(team => team.slug)))
    : []
  const taken = new Set(existing.map(row => row.slug))

  const inserted: string[] = []
  for (const team of valid) {
    if (taken.has(team.slug)) continue
    const ownerType = team.ownerType ?? 'platform'
    await db.insert(schema.teams).values({
      id: newId('tem'),
      ownerType,
      ownerId: ownerType === 'platform' ? null : (team.ownerId ?? null),
      kind: team.kind ?? DEFAULT_TEAM_KIND,
      name: team.name,
      searchText: teamSearchText(team.name),
      description: team.description ?? null,
      slug: team.slug,
      public: team.public ?? false,
      contactEmail: team.contactEmail ?? null,
      formRef: team.formRef ?? null,
      startsAt: seedDate(team.startsAt),
      endsAt: seedDate(team.endsAt),
    }).onConflictDoNothing()
    inserted.push(team.slug)
    taken.add(team.slug)
  }
  return { inserted, skipped: teams.map(team => team.slug).filter(slug => !inserted.includes(slug)) }
}

let seeding: Promise<void> | undefined

/**
 * Runs the `teams.seed` option (teams, then projects) once per server when `teams.seed.enabled` is on (`NUXT_TEAMS_SEED_ENABLED=true`), after
 * the ladders are stored. A failure is logged and retried on the next request.
 */
export function ensureTeamsSeeded(): Promise<void> {
  seeding ??= (async () => {
    const config = useRuntimeConfig() as unknown as { teams?: { seed?: { enabled?: boolean | string, teams?: TeamSeed[], projects?: ProjectSeed[] } } }
    const seed = config.teams?.seed
    // An env override arrives as a string.
    const enabled = seed?.enabled === true || seed?.enabled === 'true'
    if (!enabled) return
    if (seed?.teams?.length) {
      const { inserted, skipped } = await seedTeams(seed.teams)
      console.info(`[teams] seed: inserted ${inserted.length} teams, skipped ${skipped.length}`)
    }
    if (seed?.projects?.length) {
      const { inserted, skipped } = await seedProjects(seed.projects)
      console.info(`[teams] seed: inserted ${inserted.length} projects, skipped ${skipped.length}`)
    }
  })().catch((error: unknown) => {
    seeding = undefined
    console.error('[teams] seed failed; retried on the next request', error)
  })
  return seeding
}
