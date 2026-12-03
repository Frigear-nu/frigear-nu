import { schema } from '@nuxthub/db'
import { and, not, or } from 'drizzle-orm'
import type { Table } from 'drizzle-orm'
import { defineSeed, matchSeedRows } from '@frigear-nu/module-kit/seed'
import type { SeedContext } from '@frigear-nu/module-kit/seed'
import type {} from '@frigear-nu/users'
import type { TeamLadder, Translated } from '../../types'
import { ladderKeys } from '../utils/ladders'
import {
  NEUTRAL_PROJECT_NAME,
  NEUTRAL_TEAM_NAMES,
  isValidSeedTeamSlug,
  seedItemKey,
  seedLadderSplit,
  seedOperationKeyOf,
  seedRoleWeights,
  seedTeamSlug,
  teamsSeedServices,
  teamsSeedSettings,
} from '../seed'
import type { ProjectSeedItem, SeedTeam, TeamSeedItem, TeamsSeedSettings } from '../seed'
import { teamsLadderOption } from './utils/teams-ladders'

// The `operations` table exists only when `@frigear-nu/operations` is installed: teams does not import it.
const operationsTable = (schema as unknown as Record<string, Table | undefined>).operations

/**
 * Teams, members, projects and (when the app configures them) role mapping rules. Teams come per seeded operation
 * from `modules.teams.perOperation` (by the operation's item key), else three neutral teams per operation, or on the
 * platform when no operation is seeded. Member roles come from the configured ladders (the module option `ladders`):
 * a few members per team at the kind's `leadFrom` or above, the rest below it. Personas join a team with `team` and
 * `teamRole` in their seed config. `team_members.status` and crew's columns are left to the crew seed
 * (`ctx.decorate`); `searchText` is filled by the `reindex` step.
 */
export default defineSeed({
  name: 'teams',
  dependsOn: ['users', 'operations'],
  optional: ['operations'],
  tables: [schema.teams, schema.teamMembers, schema.teamRoleMappings, schema.projects, schema.projectMembers, schema.projectTeams],
  // The ladders are stored from the module option `ladders` on the first request (`ensureTeamLaddersSeeded`), and the
  // kind is their primary key: a seed row could not be told apart from a stored one.
  skip: ['team_role_ladders'],
  settings: teamsSeedSettings,
  services: () => ({ ...teamsSeedServices(teamsLadderOption()) }),
  cleanup: {
    // Rows the app added to demo teams and projects (members, links, rules), before the demo rows themselves.
    also: [
      matchSeedRows(schema.teamMembers, (t, seed) => and(seed.marked(t.teamId), not(seed.marked(t.id)))!),
      matchSeedRows(schema.teamRoleMappings, (t, seed) => and(seed.marked(t.teamId), not(seed.marked(t.id)))!),
      matchSeedRows(schema.projectMembers, (t, seed) => and(seed.marked(t.projectId), not(seed.marked(t.id)))!),
      matchSeedRows(schema.projectTeams, (t, seed) => and(or(seed.marked(t.projectId), seed.marked(t.teamId)), not(seed.marked(t.id)))!),
    ],
  },
  plan(ctx, settings) {
    const people = planPeople(ctx)
    const owners = planOwners(ctx, settings)
    const members = new Map<string, PlannedMember[]>()
    for (const owner of owners) {
      for (const team of planTeams(ctx, settings, owner)) members.set(team.id, [])
    }
    planPersonaMembers(ctx, people, members)
    for (const owner of owners) planFillerMembers(ctx, settings, owner, people, members)
    for (const owner of owners) planProjects(ctx, settings, owner, people, members)
    planMappings(ctx, settings, owners)
  },
  validate(plan) {
    const errors: string[] = []
    const ladders = teamsLadderOption()
    const teams = new Map(plan.rows(schema.teams).map(team => [team.id, team]))
    for (const member of plan.rows(schema.teamMembers)) {
      const team = teams.get(member.teamId)
      const keys = ladderKeys(team && ladders[team.kind])
      if (!keys.includes(member.role)) errors.push(`team_members ${member.id}: "${member.role}" is not a role of the ${team?.kind} ladder.`)
    }
    const leads = new Map<string, number>()
    for (const member of plan.rows(schema.projectMembers)) {
      if (member.role !== 'lead' && member.role !== 'member') errors.push(`project_members ${member.id}: "${member.role}" is not lead or member.`)
      if (member.role === 'lead') leads.set(member.projectId, (leads.get(member.projectId) ?? 0) + 1)
    }
    for (const project of plan.rows(schema.projects)) {
      if (!leads.get(project.id)) errors.push(`projects ${project.id}: no lead.`)
      if (!project.slug || !isValidSeedTeamSlug(project.slug)) errors.push(`projects ${project.id}: "${project.slug}" is not a valid slug.`)
    }
    for (const team of teams.values()) {
      if (!team.slug || !isValidSeedTeamSlug(team.slug)) errors.push(`teams ${team.id}: "${team.slug}" is not a valid slug.`)
    }
    return errors
  },
})

type Context = SeedContext<TeamsSeedSettings>

/** An owner of teams: a seeded operation, or the platform. */
type Owner = {
  operationKey: string | null
  ownerType: 'operation' | 'platform'
  ownerId: string | null
  startsAt: Date | null
  endsAt: Date | null
  teams: TeamSeedItem[]
  projects: ProjectSeedItem[] | undefined
}

type People = {
  /** Filler users (no persona), the pool members are drawn from. */
  filler: number[]
  /** The user of the first `admin` persona, who adds members; else nobody. */
  staffId: number | null
}

type PlannedMember = { userId: number, role: string, kind: string }

const DAY = 86_400_000

const text = (ctx: Context, value: Translated): Translated => typeof value === 'string' ? value : ctx.t(value)

/** A date between `from` and `to` (whole days, `from` when `to` is earlier). */
const between = (ctx: Context, from: Date, to: Date): Date =>
  ctx.at(ctx.rng.int(0, Math.max(0, Math.floor((to.getTime() - from.getTime()) / DAY))), from)

const earliest = (...dates: Array<Date | null>): Date =>
  new Date(Math.min(...dates.filter((date): date is Date => !!date).map(date => date.getTime())))

function planPeople(ctx: Context): People {
  const personas = ctx.services.users.personas()
  const personaIds = new Set(personas.map(persona => persona.user.id))
  return {
    filler: ctx.refs(schema.users).all().map(user => user.id!).filter(id => !personaIds.has(id)),
    staffId: personas.find(persona => persona.roles.includes('admin'))?.user.id ?? null,
  }
}

/** The seeded operations (with their teams and projects from the settings), and the platform when it has any. */
function planOwners(ctx: Context, settings: TeamsSeedSettings): Owner[] {
  type OperationRow = { id: string, slug: string, startsAt: Date, endsAt: Date | null }
  const operations = operationsTable ? (ctx.refs(operationsTable).all() as unknown as OperationRow[]) : []
  const seeded = operations.flatMap((row) => {
    const operationKey = seedOperationKeyOf(row.slug)
    return operationKey ? [{ row, operationKey }] : []
  })
  const known = new Set(seeded.map(({ operationKey }) => operationKey))
  if (seeded.length) {
    const unknown = [...Object.keys(settings.perOperation ?? {}), ...Object.keys(settings.projects?.perOperation ?? {})]
      .filter(operationKey => !known.has(operationKey))
    if (unknown.length) {
      throw new Error(`[teams] the seed config names operations the operations seed did not make: ${[...new Set(unknown)].join(', ')} (seeded: ${[...known].join(', ')}).`)
    }
  }
  const neutral = NEUTRAL_TEAM_NAMES.map(name => ({ name }))
  const owners: Owner[] = seeded.map(({ row, operationKey }) => ({
    operationKey,
    ownerType: 'operation',
    ownerId: row.id,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    teams: settings.perOperation ? settings.perOperation[operationKey] ?? [] : neutral,
    projects: settings.projects ? settings.projects.perOperation?.[operationKey] ?? [] : undefined,
  }))
  const platform = settings.platform ?? (seeded.length ? [] : neutral)
  if (platform.length || settings.projects?.platform?.length) {
    owners.push({
      operationKey: null,
      ownerType: 'platform',
      ownerId: null,
      startsAt: null,
      endsAt: null,
      teams: platform,
      projects: settings.projects ? settings.projects.platform ?? [] : undefined,
    })
  }
  return owners
}

function planTeams(ctx: Context, settings: TeamsSeedSettings, owner: Owner): SeedTeam[] {
  const where = owner.operationKey ? `the operation "${owner.operationKey}"` : 'the platform'
  const planned: SeedTeam[] = []
  const created = ctx.at(-ctx.rng.int(20, 60), earliest(owner.startsAt, ctx.now))
  owner.teams.forEach((item, index) => {
    const key = seedItemKey(item)
    const kind = 'kind' in item && item.kind ? item.kind : settings.kind
    ctx.services.teams.ladder(kind)
    if (!key) throw new Error(`[teams] a team on ${where} has no key: give it a "key".`)
    if (planned.some(team => team.key === key)) throw new Error(`[teams] the team key "${key}" is used twice on ${where}.`)
    const slug = seedTeamSlug(owner.operationKey, key)
    if (!isValidSeedTeamSlug(slug) || slug.length > 128) throw new Error(`[teams] "${slug}" is not a valid team slug.`)
    const parentKey = 'parent' in item ? item.parent : undefined
    const parent = parentKey ? planned.find(team => team.key === parentKey) : undefined
    if (parentKey && !parent) throw new Error(`[teams] the parent "${parentKey}" of "${key}" is not a team listed before it on ${where}.`)
    const size = ctx.count(settings.members)
    const id = ctx.id('tem')
    ctx.row(schema.teams, {
      id,
      ownerType: owner.ownerType,
      ownerId: owner.ownerId,
      parentId: parent?.id ?? null,
      kind,
      name: text(ctx, item.name),
      description: 'description' in item && item.description ? text(ctx, item.description) : null,
      capacity: 'capacity' in item && item.capacity ? item.capacity : size + ctx.rng.int(0, 4),
      sort: index,
      slug,
      public: 'public' in item && item.public !== undefined ? item.public : true,
      image: null,
      contactEmail: ctx.email(slug),
      formRef: null,
      startsAt: owner.startsAt,
      endsAt: owner.endsAt,
      createdAt: created,
      updatedAt: created,
    })
    const team: SeedTeam = { id, key, kind, slug, ownerType: owner.ownerType, ownerId: owner.ownerId, operationKey: owner.operationKey }
    ctx.services.teams.addTeam(team)
    planned.push(team)
  })
  return planned
}

function planMember(ctx: Context, input: { team: SeedTeam, userId: number, role: string, addedBy: number | null, self?: boolean }, members: Map<string, PlannedMember[]>) {
  const settings = ctx.settings
  const team = ctx.refs(schema.teams).byId(input.team.id)
  const createdAt = between(ctx, team.createdAt as Date, earliest(team.startsAt as Date | null, ctx.now))
  const shown = ctx.rng.chance(settings.showPubliclyShare)
  ctx.row(schema.teamMembers, {
    id: ctx.id('tmm'),
    teamId: input.team.id,
    userId: input.userId,
    role: input.role,
    status: null,
    addedBy: input.self ? null : input.addedBy,
    showPublicly: shown,
    showPubliclySetBy: shown ? input.userId : null,
    showPubliclySetAt: shown ? between(ctx, createdAt, ctx.now) : null,
    createdAt,
    updatedAt: createdAt,
  })
  members.get(input.team.id)!.push({ userId: input.userId, role: input.role, kind: input.team.kind })
}

/**
 * Personas with `team` (a team key, else a kind) join the first matching team of every owner that has one, with
 * `teamRole` (default: the ladder's lowest role), e.g. `{ key: 'crew', team: 'bar', teamRole: 'bartender' }`.
 */
function planPersonaMembers(ctx: Context, people: People, members: Map<string, PlannedMember[]>) {
  for (const persona of ctx.services.users.personas()) {
    const wanted = persona.config.team
    if (wanted === undefined) continue
    if (typeof wanted !== 'string' || !wanted) throw new Error(`[teams] the persona "${persona.key}" has a "team" that is not a team key or kind.`)
    const teams = ctx.services.teams.teams()
    const chosen = [...new Set(teams.map(team => team.operationKey))].flatMap((operationKey) => {
      const ofOwner = teams.filter(team => team.operationKey === operationKey)
      const team = ofOwner.find(candidate => candidate.key === wanted) ?? ofOwner.find(candidate => candidate.kind === wanted)
      return team ? [team] : []
    })
    if (!chosen.length) throw new Error(`[teams] the persona "${persona.key}" names the team "${wanted}", but no seeded team has that key or kind.`)
    for (const team of chosen) {
      const roles = ctx.services.teams.roles(team.kind)
      const role = persona.config.teamRole ?? roles[0]
      if (typeof role !== 'string' || !roles.includes(role)) {
        throw new Error(`[teams] the persona "${persona.key}" has the team role "${String(role)}", which is not on the ${team.kind} ladder (${roles.join(', ')}).`)
      }
      planMember(ctx, { team, userId: persona.user.id, role, addedBy: people.staffId }, members)
    }
  }
}

/**
 * Filler members of one owner's teams, drawn from a shuffled pool so nobody is on two teams of the owner while there
 * are people left. The first `leads` members of a team that has leads hold a role at `leadFrom` or above.
 */
function planFillerMembers(ctx: Context, settings: TeamsSeedSettings, owner: Owner, people: People, members: Map<string, PlannedMember[]>) {
  const pool = ctx.rng.shuffle(people.filler)
  if (!pool.length) return
  let cursor = 0
  for (const team of ctx.services.teams.teams({ operationKey: owner.operationKey })) {
    const taken = new Set(members.get(team.id)!.map(member => member.userId))
    const ladder: TeamLadder = ctx.services.teams.ladder(team.kind)
    const { below, leads } = seedLadderSplit(ladder)
    const size = Math.min(ctx.count(settings.members), pool.length)
    const leadCount = leads.length ? Math.min(ctx.count(settings.leads), size) : 0
    let added = 0
    for (let tries = 0; added < size && tries < pool.length; tries++) {
      const userId = pool[cursor++ % pool.length]!
      if (taken.has(userId)) continue
      taken.add(userId)
      // A ladder led from its lowest role has nothing below it: everybody leads.
      const roles = added < leadCount || !below.length ? leads : below
      const role = ctx.rng.weighted(seedRoleWeights(roles))
      planMember(ctx, { team, userId, role, addedBy: people.staffId, self: ctx.rng.chance(0.2) }, members)
      added++
    }
  }
}

function planProjects(ctx: Context, settings: TeamsSeedSettings, owner: Owner, people: People, members: Map<string, PlannedMember[]>) {
  const teams = ctx.services.teams.teams({ operationKey: owner.operationKey })
  const where = owner.operationKey ? `the operation "${owner.operationKey}"` : 'the platform'
  // Unset: one neutral project for an owner with two teams or more, worked on by the first two.
  const items: ProjectSeedItem[] = owner.projects
    ?? (teams.length >= 2 ? [{ name: NEUTRAL_PROJECT_NAME, teams: teams.slice(0, 2).map(team => team.key) }] : [])
  const keys = new Set<string>()
  items.forEach((item, index) => {
    const key = seedItemKey(item)
    if (!key) throw new Error(`[teams] a project on ${where} has no key: give it a "key".`)
    if (keys.has(key)) throw new Error(`[teams] the project key "${key}" is used twice on ${where}.`)
    keys.add(key)
    const slug = seedTeamSlug(owner.operationKey, key)
    if (!isValidSeedTeamSlug(slug) || slug.length > 128) throw new Error(`[teams] "${slug}" is not a valid project slug.`)
    const linked = ('teams' in item ? item.teams ?? [] : []).map(teamKey => ctx.services.teams.team(owner.operationKey, teamKey))
    const created = ctx.at(-ctx.rng.int(10, 40), earliest(owner.startsAt, ctx.now))
    const id = ctx.id('prj')
    ctx.row(schema.projects, {
      id,
      ownerType: owner.ownerType,
      ownerId: owner.ownerId,
      name: text(ctx, item.name),
      description: 'description' in item && item.description ? text(ctx, item.description) : null,
      content: 'content' in item && item.content ? text(ctx, item.content) : null,
      slug,
      public: 'public' in item && item.public !== undefined ? item.public : true,
      image: null,
      contactEmail: ctx.email(`${slug}-project`),
      formRef: null,
      startsAt: owner.startsAt,
      endsAt: owner.endsAt,
      sort: index,
      createdAt: created,
      updatedAt: created,
    })
    linked.forEach((team, sort) => {
      ctx.row(schema.projectTeams, { id: ctx.id('ptm'), projectId: id, teamId: team.id, note: null, sort, createdAt: created, updatedAt: created })
    })

    // The lead: a lead of the first team working on it, else one of its members, else anybody.
    const teamMembers = linked.flatMap(team => members.get(team.id) ?? [])
    const lead = teamMembers.find(member => ctx.services.teams.isLead(member.kind, member.role))?.userId
      ?? teamMembers[0]?.userId
      ?? (people.filler.length ? ctx.rng.pick(people.filler) : undefined)
    if (lead === undefined) return
    const candidates = [...new Set((teamMembers.length ? teamMembers.map(member => member.userId) : people.filler).filter(userId => userId !== lead))]
    const others = ctx.rng.pickMany(candidates, ctx.count(settings.projectMembers))
    for (const [userId, role] of [[lead, 'lead'], ...others.map(userId => [userId, 'member'])] as Array<[number, 'lead' | 'member']>) {
      const createdAt = between(ctx, created, earliest(owner.startsAt, ctx.now))
      const shown = ctx.rng.chance(settings.showPubliclyShare)
      ctx.row(schema.projectMembers, {
        id: ctx.id('prm'),
        projectId: id,
        userId,
        role,
        addedBy: people.staffId,
        showPublicly: shown,
        showPubliclySetBy: shown ? userId : null,
        showPubliclySetAt: shown ? between(ctx, createdAt, ctx.now) : null,
        createdAt,
        updatedAt: createdAt,
      })
    }
  })
}

/** The app's role mapping rules, checked like the mapping route checks them (`assertTeamMappingTarget`). */
function planMappings(ctx: Context, settings: TeamsSeedSettings, owners: Owner[]) {
  for (const mapping of settings.mappings ?? []) {
    const operationKey = mapping.operation ?? null
    const owner = owners.find(candidate => candidate.operationKey === operationKey)
    if (operationKey && !owner) throw new Error(`[teams] a mapping rule names the operation "${operationKey}", which the operations seed did not make.`)
    const team = mapping.team ? ctx.services.teams.team(operationKey, mapping.team) : undefined
    const roles = team ? ctx.services.teams.roles(team.kind) : Object.values(ctx.services.teams.ladders()).flatMap(ladder => ladderKeys(ladder))
    if (!roles.includes(mapping.teamRole)) {
      throw new Error(`[teams] the mapping rule's team role "${mapping.teamRole}" is not on ${team ? `the ${team.kind} ladder` : 'any ladder'}.`)
    }
    const match = 'role' in mapping.match
      ? (mapping.match.except?.length ? { role: mapping.match.role, except: [...new Set(mapping.match.except)].sort() } : { role: mapping.match.role })
      : { plan: mapping.match.plan }
    const created = ctx.at(-ctx.rng.int(5, 30), earliest(owner?.startsAt ?? null, ctx.now))
    ctx.row(schema.teamRoleMappings, {
      id: ctx.id('trm'),
      ownerType: owner?.ownerType ?? 'platform',
      ownerId: owner?.ownerId ?? null,
      teamId: team?.id ?? null,
      match,
      teamRole: mapping.teamRole,
      priority: mapping.priority,
      createdAt: created,
      updatedAt: created,
    })
  }
}
