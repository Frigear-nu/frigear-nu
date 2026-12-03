import { beforeEach, describe, expect, it, vi } from 'vitest'
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { defineSeed } from '@frigear-nu/module-kit/seed'
import type { SeedConfig, SeedDefinition } from '@frigear-nu/module-kit/seed'
import { planSeed } from '@frigear-nu/module-kit/seed/testing'
import type { UsersSeedPersona, UsersSeedServices } from '@frigear-nu/users'
import * as teamsSchema from '../../src/runtime/server/db/schema.sqlite'
import { mergeTeamLadders, isLeadRole, ladderKeys } from '../../src/runtime/utils/ladders'
import { isValidSeedTeamSlug, seedOperationKeyOf } from '../../src/runtime/seed'
import type { TeamLadder } from '../../src/types'

const users = sqliteTable('users', {
  id: integer().primaryKey({ autoIncrement: true }),
  email: text().notNull().unique(),
  name: text().notNull(),
  createdAt: integer({ mode: 'timestamp' }).notNull(),
})
// The columns of `@frigear-nu/operations` the teams seed reads (teams does not import operations).
const operations = sqliteTable('operations', {
  id: text().primaryKey(),
  slug: text().notNull().unique(),
  startsAt: integer({ mode: 'timestamp' }).notNull(),
  endsAt: integer({ mode: 'timestamp' }),
})
vi.mock('@nuxthub/db', () => ({ schema: { ...teamsSchema, users, operations } }))

// The module option `ladders` as `module.ts` stores it in the runtime config (merged over `default`).
let ladders: Record<string, TeamLadder> = mergeTeamLadders(undefined)
vi.stubGlobal('useRuntimeConfig', () => ({ teams: { ladders } }))

const { default: teamsSeed } = await import('../../src/runtime/server/seed')
const { teams, teamMembers, teamRoleMappings, projects, projectMembers, projectTeams } = teamsSchema

const BAR: TeamLadder = {
  roles: [
    { key: 'volunteer', label: 'Volunteer' },
    { key: 'bartender', label: 'Bartender' },
    { key: 'lead', label: 'Lead' },
    { key: 'coordinator', label: 'Coordinator' },
  ],
  leadFrom: 'lead',
}

/** A stand-in for the users seed with its `ctx.services.users` contract: the personas, then 30 filler people. */
const usersSeed = defineSeed({
  name: 'users',
  tables: [users],
  services: (): UsersSeedServices => {
    const personas: UsersSeedPersona[] = []
    return {
      personas: () => [...personas],
      persona: key => personas.find(persona => persona.key === key)!,
      addPersona: persona => void personas.push(persona),
    }
  },
  plan(ctx) {
    for (const persona of ctx.config.personas ?? []) {
      const user = { id: ctx.userId(), email: ctx.email(persona.key), name: persona.key, createdAt: ctx.at('-90d') }
      ctx.row(users, user)
      ctx.services.users.addPersona({ key: persona.key, roles: persona.roles ?? [], config: persona, user })
    }
    for (let index = 0; index < 30; index++) {
      ctx.row(users, { id: ctx.userId(), email: ctx.email(`filler ${index}`), name: `Filler ${index}`, createdAt: ctx.at('-60d') })
    }
  },
}) as SeedDefinition

/** A stand-in for the operations seed: its neutral items (`demo-operation-1` running, `demo-operation-2` later), or the config's keys. */
const operationsSeed = defineSeed({
  name: 'operations',
  tables: [operations],
  plan(ctx) {
    const items = (ctx.config.modules?.operations as { items?: Array<{ key: string }> } | undefined)?.items
      ?? [{ key: 'operation-1' }, { key: 'operation-2' }]
    items.forEach((item, index) => {
      const startsAt = ctx.at(index ? '+2mo' : '-2d')
      ctx.row(operations, { id: ctx.id('opr'), slug: `demo-${item.key}`, startsAt, endsAt: ctx.at('+5d', startsAt) })
    })
  },
}) as SeedDefinition

const now = '2027-03-01T00:00:00.000Z'
const personas = [{ key: 'admin', roles: ['admin'] }, { key: 'member' }]
const seeds = [teamsSeed as SeedDefinition, usersSeed, operationsSeed]

const plan = (config: SeedConfig, options: { size?: 'small' | 'demo', withOperations?: boolean } = {}) => planSeed({
  seeds: options.withOperations === false ? [teamsSeed as SeedDefinition, usersSeed] : seeds,
  config: { locales: ['da', 'en'], personas, ...config },
  now,
  size: options.size,
})

type TeamRow = typeof teams.$inferInsert
type MemberRow = typeof teamMembers.$inferInsert

describe('teams seed', () => {
  beforeEach(() => {
    ladders = mergeTeamLadders(undefined)
  })

  it('falls back to three neutral teams per seeded operation, with roles of the default ladder', async () => {
    const result = await plan({})
    const rows = result.rows(teams) as TeamRow[]
    const operationRows = result.rows(operations)
    expect(rows).toHaveLength(6)
    expect(rows.map(row => row.slug)).toEqual([
      'demo-operation-1-team-1', 'demo-operation-1-team-2', 'demo-operation-1-team-3',
      'demo-operation-2-team-1', 'demo-operation-2-team-2', 'demo-operation-2-team-3',
    ])
    expect(rows[0]!.name).toEqual({ da: 'Team 1', en: 'Team 1' })
    for (const row of rows) {
      expect(row.id).toMatch(/^tem_seed_/)
      expect(row.kind).toBe('default')
      expect(row.ownerType).toBe('operation')
      expect(isValidSeedTeamSlug(row.slug!)).toBe(true)
      const operation = operationRows.find(candidate => candidate.id === row.ownerId)!
      expect(seedOperationKeyOf(operation.slug)).toBe(row.slug!.split('-team-')[0]!.slice('demo-'.length))
      expect(row.startsAt).toEqual(operation.startsAt)
      expect(row.contactEmail).toMatch(/@example\.test$/)
    }
    const members = result.rows(teamMembers) as MemberRow[]
    expect(members).toHaveLength(6 * 4)
    expect(new Set(members.map(member => member.role))).toEqual(new Set(['member', 'lead']))
    for (const team of rows) {
      const ofTeam = members.filter(member => member.teamId === team.id)
      expect(ofTeam.filter(member => member.role === 'lead')).toHaveLength(1)
    }
  })

  it('makes platform teams when no operation is seeded', async () => {
    const rows = (await plan({}, { withOperations: false })).rows(teams) as TeamRow[]
    expect(rows.map(row => [row.ownerType, row.ownerId, row.slug])).toEqual([
      ['platform', null, 'demo-team-1'], ['platform', null, 'demo-team-2'], ['platform', null, 'demo-team-3'],
    ])
  })

  it('takes the teams per operation and the kind from the config, with roles from the configured ladder', async () => {
    ladders = mergeTeamLadders({ bar: BAR })
    const config = {
      modules: {
        operations: { items: [{ key: 'festival' }, { key: 'xmas' }] },
        teams: {
          kind: 'bar',
          perOperation: {
            festival: ['Bar Nord', { key: 'south', name: { da: 'Bar Syd', en: 'Bar South' } }, { name: 'Runners', kind: 'default' }],
            xmas: [{ da: 'Bar', en: 'Bar' }],
          },
        },
      },
    }
    const result = await plan(config, { size: 'demo' })
    const rows = result.rows(teams) as TeamRow[]
    expect(rows.map(row => [row.slug, row.kind])).toEqual([
      ['demo-festival-bar-nord', 'bar'],
      ['demo-festival-south', 'bar'],
      ['demo-festival-runners', 'default'],
      ['demo-xmas-bar', 'bar'],
    ])
    const members = result.rows(teamMembers) as MemberRow[]
    const pairs = new Set<string>()
    for (const member of members) {
      const team = rows.find(row => row.id === member.teamId)!
      const ladder = ladders[team.kind]!
      expect(ladderKeys(ladder)).toContain(member.role)
      pairs.add(`${member.teamId}:${member.userId}`)
    }
    // One member per (team, user).
    expect(pairs.size).toBe(members.length)
    for (const team of rows) {
      const ofTeam = members.filter(member => member.teamId === team.id)
      expect(ofTeam).toHaveLength(8)
      const keys = ladderKeys(ladders[team.kind])
      // Two leads per team at `leadFrom` or above, everybody else below it.
      expect(ofTeam.filter(member => isLeadRole(keys, member.role, ladders[team.kind]!.leadFrom))).toHaveLength(2)
    }
    // Nobody is on two teams of one operation while people are left (30 filler people, 24 places on the festival).
    const festival = members.filter(member => rows.find(row => row.id === member.teamId)!.slug!.startsWith('demo-festival-'))
    expect(new Set(festival.map(member => member.userId)).size).toBe(festival.length)
  })

  it('gives nobody a lead role on a kind nobody leads', async () => {
    ladders = mergeTeamLadders({ firstaid: { roles: [{ key: 'helper', label: 'Helper' }, { key: 'medic', label: 'Medic' }] } })
    const result = await plan({ modules: { teams: { kind: 'firstaid' } } })
    const roles = new Set((result.rows(teamMembers) as MemberRow[]).map(member => member.role))
    expect([...roles].every(role => ['helper', 'medic'].includes(role))).toBe(true)
  })

  it('puts a persona on the team named in its config, with its team role', async () => {
    ladders = mergeTeamLadders({ bar: BAR })
    const config = {
      personas: [...personas, { key: 'crew', roles: ['crew'], team: 'bar', teamRole: 'bartender' }],
      modules: {
        operations: { items: [{ key: 'festival' }, { key: 'xmas' }] },
        teams: { kind: 'bar', perOperation: { festival: ['Bar Nord', 'Bar Syd'], xmas: ['Bar'] } },
      },
    }
    const result = await plan(config)
    const crew = result.rows(users).find(user => user.email === 'crew@example.test')!
    const rows = result.rows(teams) as TeamRow[]
    const memberships = (result.rows(teamMembers) as MemberRow[]).filter(member => member.userId === crew.id)
    // The first `bar` team of the festival (by kind), and the xmas team keyed `bar`.
    expect(memberships.map(member => [rows.find(row => row.id === member.teamId)!.slug, member.role])).toEqual([
      ['demo-festival-bar-nord', 'bartender'],
      ['demo-xmas-bar', 'bartender'],
    ])
    // Other personas are never filler members.
    const admin = result.rows(users).find(user => user.email === 'admin@example.test')!
    expect((result.rows(teamMembers) as MemberRow[]).some(member => member.userId === admin.id)).toBe(false)

    await expect(plan({ ...config, personas: [{ key: 'crew', team: 'bar', teamRole: 'captain' }] })).rejects.toThrow(/not on the bar ladder/)
    await expect(plan({ ...config, personas: [{ key: 'crew', team: 'kitchen' }] })).rejects.toThrow(/no seeded team has that key or kind/)
  })

  it('refuses unknown kinds and operation keys', async () => {
    await expect(plan({ modules: { teams: { kind: 'bar' } } })).rejects.toThrow(/no ladder for the team kind "bar"/)
    await expect(plan({ modules: { teams: { perOperation: { festival: ['Bar'] } } } })).rejects.toThrow(/operations the operations seed did not make: festival/)
  })

  it('makes a neutral project per operation, led by a team lead, with its teams linked', async () => {
    const result = await plan({})
    const rows = result.rows(projects)
    expect(rows.map(row => row.slug)).toEqual(['demo-operation-1-project-1', 'demo-operation-2-project-1'])
    const teamRows = result.rows(teams) as TeamRow[]
    const members = result.rows(teamMembers) as MemberRow[]
    for (const project of rows) {
      const links = result.rows(projectTeams).filter(link => link.projectId === project.id)
      expect(links).toHaveLength(2)
      for (const link of links) expect(teamRows.find(team => team.id === link.teamId)!.ownerId).toBe(project.ownerId)
      const people = result.rows(projectMembers).filter(member => member.projectId === project.id)
      const lead = people.find(member => member.role === 'lead')!
      expect(people.filter(member => member.role === 'lead')).toHaveLength(1)
      expect(members.find(member => member.userId === lead.userId && member.teamId === links[0]!.teamId)?.role).toBe('lead')
      expect(people.filter(member => member.role === 'member')).toHaveLength(1)
    }
  })

  it('takes projects and mapping rules from the config', async () => {
    ladders = mergeTeamLadders({ bar: BAR })
    const config = {
      modules: {
        operations: { items: [{ key: 'festival' }] },
        teams: {
          kind: 'bar',
          perOperation: { festival: ['Bar Nord', 'Bar Syd', 'Build'] },
          projects: { perOperation: { festival: [{ key: 'stage', name: 'Stage build', teams: ['build'] }] } },
          mappings: [
            { operation: 'festival', match: { role: 'coordinator' }, teamRole: 'coordinator' },
            { operation: 'festival', team: 'bar-nord', match: { plan: 'member' }, teamRole: 'volunteer', priority: 1 },
          ],
        },
      },
    }
    const result = await plan(config)
    expect(result.rows(projects).map(row => row.slug)).toEqual(['demo-festival-stage'])
    expect(result.rows(projectTeams)).toHaveLength(1)
    const rules = result.rows(teamRoleMappings)
    const nord = (result.rows(teams) as TeamRow[]).find(team => team.slug === 'demo-festival-bar-nord')!
    expect(rules.map(rule => [rule.teamId, rule.match, rule.teamRole, rule.priority])).toEqual([
      [null, { role: 'coordinator' }, 'coordinator', 0],
      [nord.id, { plan: 'member' }, 'volunteer', 1],
    ])
    expect(rules.every(rule => rule.ownerId === nord.ownerId && rule.id!.startsWith('trm_seed_'))).toBe(true)

    // No projects with `projects: {}`, and a rule's role must be on the team's ladder.
    const teamsConfig = config.modules.teams
    expect((await plan({ modules: { ...config.modules, teams: { ...teamsConfig, projects: {}, mappings: [] } } })).rows(projects)).toEqual([])
    await expect(plan({ modules: { ...config.modules, teams: { ...teamsConfig, mappings: [{ operation: 'festival', team: 'bar-nord', match: { role: 'x' }, teamRole: 'medic' }] } } }))
      .rejects.toThrow(/not on the bar ladder/)
  })

  it('is deterministic and leaves the crew columns alone', async () => {
    const first = await plan({}, { size: 'demo' })
    const second = await plan({}, { size: 'demo' })
    expect(first.rows(teamMembers)).toEqual(second.rows(teamMembers))
    expect((first.rows(teamMembers) as MemberRow[]).every(member => member.status === null)).toBe(true)
    expect(first.counts()).toMatchObject({ teams: 6, team_members: 48, projects: 2, project_teams: 4, project_members: 8 })
    expect(first.rows(teamRoleMappings)).toEqual([])
  })
})
