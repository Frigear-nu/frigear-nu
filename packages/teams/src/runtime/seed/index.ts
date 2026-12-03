// `@frigear-nu/teams/seed`: the settings and pure helpers of the teams seed (`runtime/server/seed.ts`), for the app's
// seed config and for later seeds (crew, shifts) that read the demo teams and their ladders. No database, no Nitro, no
// faker import. The package ships neutral fallbacks only: generic team and project names, never an organisation.
import { z } from 'zod'
import type { TeamLadder, Translated } from '../../types'
import { DEFAULT_TEAM_KIND, isLeadRole, ladderKeys, roleAtLeast } from '../utils/ladders'
import { TEAM_SLUG_PATTERN, isReservedTeamSlug, slugifyTeamName } from '../utils/slug'

/** Every seeded team and project slug starts with this, like the seeded operations (`demo-<key>`). */
export const SEED_TEAM_SLUG_PREFIX = 'demo-'

/**
 * The slug of a seeded team or project: `demo-<operation key>-<key>` for one of an operation, `demo-<key>` for one of
 * the platform.
 */
export const seedTeamSlug = (operationKey: string | null, key: string): string =>
  `${SEED_TEAM_SLUG_PREFIX}${operationKey ? `${operationKey}-` : ''}${key}`

/**
 * The item key of a seeded operation's slug (`demo-<key>`), as `seedOperationKey` of `@frigear-nu/operations/seed`
 * reads it. Teams does not import operations.
 */
export const seedOperationKeyOf = (slug: string): string | undefined =>
  slug.startsWith(SEED_TEAM_SLUG_PREFIX) ? slug.slice(SEED_TEAM_SLUG_PREFIX.length) : undefined

const translated = z.union([z.string().trim().min(1), z.record(z.string(), z.string().trim().min(1))])
const key = z.string().regex(TEAM_SLUG_PATTERN, 'Use lowercase letters, numbers and dashes.').max(60)
const counts = z.object({ small: z.number().int().min(0), demo: z.number().int().min(0) })

/**
 * One team of the seed config: a name, or an object. `key` (default: the name as a slug) names the team for personas
 * (`team`), projects and mapping rules; `kind` defaults to the setting `kind`.
 */
export const teamSeedItemSchema = z.union([
  // The object first: a `{ da, en }` name would also read a `{ name, kind }` object as a name.
  z.object({
    key: key.optional(),
    name: translated,
    kind: z.string().min(1).optional(),
    description: translated.optional(),
    capacity: z.number().int().min(1).optional(),
    /** Listed on the public pages. Default `true`. */
    public: z.boolean().optional(),
    /** The key of a team of the same owner this one belongs under (listed earlier). */
    parent: key.optional(),
  }),
  translated.transform(name => ({ name })),
])

/** One project of the seed config: a name, or an object. `teams` are the keys of the owner's teams working on it. */
export const projectSeedItemSchema = z.union([
  z.object({
    key: key.optional(),
    name: translated,
    description: translated.optional(),
    /** The page body (Markdown), per language. */
    content: translated.optional(),
    public: z.boolean().optional(),
    teams: z.array(key).optional(),
  }),
  translated.transform(name => ({ name })),
])

/** A role mapping rule of the seed config: `operation` unset is the platform, `team` unset every team of the owner. */
export const teamMappingSeedSchema = z.object({
  operation: z.string().min(1).optional(),
  team: key.optional(),
  match: z.union([
    z.object({ role: z.string().min(1), except: z.array(z.string().min(1)).optional() }),
    z.object({ plan: z.string().min(1) }),
  ]),
  teamRole: z.string().min(1),
  priority: z.number().int().default(0),
})

export type TeamSeedItem = z.output<typeof teamSeedItemSchema>
export type ProjectSeedItem = z.output<typeof projectSeedItemSchema>
export type TeamMappingSeed = z.output<typeof teamMappingSeedSchema>

/** The settings of the teams seed: `modules.teams` in the app's seed config. */
export const teamsSeedSettings = z.object({
  /** The kind of a team that names none. Must be a kind of the module option `ladders` (or `default`). */
  kind: z.string().min(1).default(DEFAULT_TEAM_KIND),
  /** Teams per seeded operation, by the operation's item key. Unset: {@link NEUTRAL_TEAM_NAMES} for every operation. */
  perOperation: z.record(z.string(), z.array(teamSeedItemSchema)).optional(),
  /** Teams owned by the platform. Unset: none, or {@link NEUTRAL_TEAM_NAMES} when no operation is seeded. */
  platform: z.array(teamSeedItemSchema).optional(),
  /** Filler members per team, leads included. */
  members: counts.default({ small: 4, demo: 8 }),
  /** Members per team at the kind's `leadFrom` role or above (none for a kind nobody leads). */
  leads: counts.default({ small: 1, demo: 2 }),
  /** The share of members listed on the public page (set by themselves). */
  showPubliclyShare: z.number().min(0).max(1).default(0.3),
  /**
   * Projects, per operation key and for the platform. Unset: one neutral project for every owner with at least two
   * teams, worked on by its first two teams. `{}` seeds none.
   */
  projects: z.object({
    perOperation: z.record(z.string(), z.array(projectSeedItemSchema)).optional(),
    platform: z.array(projectSeedItemSchema).optional(),
  }).optional(),
  /** Project members next to the lead, from the members of the project's teams. */
  projectMembers: counts.default({ small: 1, demo: 3 }),
  /** Role mapping rules. Unset: none. */
  mappings: z.array(teamMappingSeedSchema).optional(),
})

export type TeamsSeedSettings = z.output<typeof teamsSeedSettings>

/** The names of the neutral fallback teams. */
export const NEUTRAL_TEAM_NAMES: readonly Record<string, string>[] = [
  { da: 'Team 1', en: 'Team 1' },
  { da: 'Team 2', en: 'Team 2' },
  { da: 'Team 3', en: 'Team 3' },
]

/** The name of the neutral fallback project. */
export const NEUTRAL_PROJECT_NAME: Readonly<Record<string, string>> = { da: 'Projekt 1', en: 'Project 1' }

/** The key of an item: its `key`, else its name (English, else the first language) as a slug. */
export function seedItemKey(item: { key?: string, name: Translated }): string {
  if (item.key) return item.key
  const name = typeof item.name === 'string' ? item.name : (item.name.en ?? Object.values(item.name)[0] ?? '')
  return slugifyTeamName(name).slice(0, 60).replace(/-+$/g, '')
}

/** Whether `slug` is a slug a team or project may have. */
export const isValidSeedTeamSlug = (slug: string): boolean => TEAM_SLUG_PATTERN.test(slug) && !isReservedTeamSlug(slug)

/** A seeded team, as the teams seed records it for later seeds (`ctx.services.teams.teams()`). */
export type SeedTeam = {
  id: string
  /** The item key (unique per owner). */
  key: string
  kind: string
  slug: string
  ownerType: 'operation' | 'platform'
  /** The operation's id, `null` for the platform. */
  ownerId: string | null
  /** The operation's item key (`modules.operations.items[].key`), `null` for the platform. */
  operationKey: string | null
}

/** What the teams seed offers other seeds, as `ctx.services.teams`. */
export interface TeamsSeedServices {
  /** Every ladder by team kind: the module option `ladders` over the shipped `default` ladder. */
  ladders: () => Readonly<Record<string, TeamLadder>>
  /** The ladder of `kind`; throws for a kind without one. */
  ladder: (kind: string) => TeamLadder
  /** The role keys of `kind`, lowest first; throws for a kind without a ladder. */
  roles: (kind: string) => string[]
  /** Whether `held` is at or above `min` on the ladder of `kind`. */
  roleAtLeast: (kind: string, held: string, min: string) => boolean
  /** Whether `role` leads a team of `kind` (at or above its `leadFrom`). */
  isLead: (kind: string, role: string) => boolean
  /** The seeded teams, in planning order, optionally of one operation (by item key; `null`: the platform's) or kind. */
  teams: (filter?: { operationKey?: string | null, kind?: string }) => SeedTeam[]
  /** The seeded team with this key on an operation (item key) or the platform (`null`); throws when there is none. */
  team: (operationKey: string | null, key: string) => SeedTeam
  /** Used by the teams seed itself to record its teams. */
  addTeam: (team: SeedTeam) => void
}

declare module '@frigear-nu/module-kit/seed' {
  interface SeedServices {
    teams: TeamsSeedServices
  }
}

/** The services of the teams seed over `ladders` (the module option's, merged over the `default` ladder). */
export function teamsSeedServices(ladders: Readonly<Record<string, TeamLadder>>): TeamsSeedServices {
  const teams: SeedTeam[] = []
  const ladder = (kind: string): TeamLadder => {
    const found = ladders[kind]
    if (!found) throw new Error(`[teams] there is no ladder for the team kind "${kind}" (kinds: ${Object.keys(ladders).join(', ')}).`)
    return found
  }
  return {
    ladders: () => ladders,
    ladder,
    roles: kind => ladderKeys(ladder(kind)),
    roleAtLeast: (kind, held, min) => roleAtLeast(ladderKeys(ladder(kind)), held, min),
    isLead: (kind, role) => isLeadRole(ladderKeys(ladder(kind)), role, ladder(kind).leadFrom),
    teams: (filter = {}) => teams.filter(team =>
      (filter.operationKey === undefined || team.operationKey === filter.operationKey)
      && (filter.kind === undefined || team.kind === filter.kind)),
    team: (operationKey, teamKey) => {
      const found = teams.find(team => team.operationKey === operationKey && team.key === teamKey)
      if (!found) throw new Error(`[teams] no seeded team "${teamKey}" on ${operationKey ? `the operation "${operationKey}"` : 'the platform'}.`)
      return found
    },
    addTeam: (team) => {
      teams.push(team)
    },
  }
}

/**
 * Weights for picking a role among `roles` (lowest first): the lowest role is the most common, each step up rarer.
 * `[['volunteer', 3], ['bartender', 2], ['lead', 1]]`.
 */
export function seedRoleWeights(roles: readonly string[]): Array<[string, number]> {
  return roles.map((role, index) => [role, roles.length - index])
}

/** The roles of a ladder split at its `leadFrom`: `below` for members, `leads` for team leads (empty when nobody leads). */
export function seedLadderSplit(ladder: TeamLadder): { below: string[], leads: string[] } {
  const keys = ladderKeys(ladder)
  const from = ladder.leadFrom ? keys.indexOf(ladder.leadFrom) : -1
  if (from < 0) return { below: keys, leads: [] }
  return { below: keys.slice(0, from), leads: keys.slice(from) }
}
