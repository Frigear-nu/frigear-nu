import { describe, expect, it, vi } from 'vitest'
import { crewSeedSettings } from '@frigear-nu/crew/seed'
import { parseFormDefinition } from '@frigear-nu/forms/utils'
import { helpSeedSettings } from '@frigear-nu/help-center/seed'
import { inboxSeedSettings } from '@frigear-nu/inbox/seed'
import { operationsSeedSettings, seedOperationLocation, seedOperationVenueLayout, seedOperationVenuePlacement } from '@frigear-nu/operations/seed'
import { shiftsSeedSettings } from '@frigear-nu/shifts/seed'
import { seedItemKey, teamsSeedSettings } from '@frigear-nu/teams/seed'
import { ladderKeys, mergeTeamLadders } from '@frigear-nu/teams/utils'
import type { TeamLadder } from '@frigear-nu/teams/utils'
import config from '../server/seed.config'

// The seed config, checked without Nuxt against what the website configures (nuxt.config.ts): every module's settings
// parse with that module's own schema, and every role, team kind, team role, team key, operation key and grant it
// names exists. A typo here would otherwise only show when someone seeds a preview. The seeds themselves (planning,
// validation, writes) are tested in their packages and were run end to end with `pnpm db:seed`.

vi.stubGlobal('defineNuxtConfig', (value: unknown) => value)
type NuxtConfig = {
  authorization: { roles: Record<string, unknown> }
  teams: { ladders: Record<string, TeamLadder> }
  i18n: { locales: Array<{ code: string }> }
  helpCenter: { settings: { requiredLocales: string[] } }
  inbox: { email: { inbound: Record<string, boolean> }, mailboxes: unknown[] }
}
const nuxtConfig = (await import('../nuxt.config')).default as unknown as NuxtConfig

const roles = Object.keys(nuxtConfig.authorization.roles)
const ladders = mergeTeamLadders(nuxtConfig.teams.ladders)
const modules = config.modules ?? {}

const operations = operationsSeedSettings.parse(modules.operations)
const operationKeys = (operations.items ?? []).map(item => item.key)
const teams = teamsSeedSettings.parse(modules.teams)
const help = helpSeedSettings.parse(modules.help)

/** The roles of a team kind's ladder, lowest first; fails the test for a kind the website has no ladder for. */
function rolesOf(kind: string): string[] {
  expect(Object.keys(ladders), `team kind "${kind}"`).toContain(kind)
  return ladderKeys(ladders[kind])
}

/** Checks a grant list's shorthands and grant objects against the website's roles and ladders. */
function checkGrants(grants: Array<string | Record<string, unknown>> | undefined) {
  for (const grant of grants ?? []) {
    if (typeof grant === 'string') {
      if (grant.startsWith('role:')) expect(roles).toContain(grant.slice('role:'.length))
      continue
    }
    if (grant.kind === 'role') expect(roles).toContain(grant.role)
    if (grant.kind === 'team' && typeof grant.teamKind === 'string') expect(rolesOf(grant.teamKind)).toContain(grant.minRole)
  }
}

describe('the website seed config', () => {
  it('uses the website\'s locales and undialable Danish numbers', () => {
    expect(config.locales).toEqual(nuxtConfig.i18n.locales.map(locale => locale.code))
    expect(config.phone).toMatchObject({ prefix: '+45', undialable: '0' })
  })

  it('gives personas only roles the website configures', () => {
    for (const persona of config.personas ?? []) {
      for (const role of persona.roles ?? []) expect(roles, `persona ${persona.key}`).toContain(role)
    }
  })

  it('has operations whose locations, layouts and placements validate', () => {
    expect(operationKeys).toEqual(['festival', 'xmas'])
    for (const item of operations.items ?? []) {
      expect(() => seedOperationLocation(item.location)).not.toThrow()
      if (item.venueLayout && item.venueLayout !== 'sample') expect(() => seedOperationVenueLayout(item.venueLayout as Record<string, unknown>)).not.toThrow()
      if (item.venuePlacement) expect(() => seedOperationVenuePlacement(item.venuePlacement!)).not.toThrow()
    }
  })

  it('has teams of the website\'s kinds, on seeded operations, with persona teams and roles on their ladders', () => {
    const teamsOf = new Map<string, Array<{ key: string, kind: string }>>()
    for (const [operationKey, items] of Object.entries(teams.perOperation ?? {})) {
      expect(operationKeys).toContain(operationKey)
      teamsOf.set(operationKey, items.map(item => ({ key: seedItemKey(item), kind: item.kind ?? teams.kind })))
    }
    for (const team of [...teamsOf.values()].flat()) rolesOf(team.kind)

    for (const [operationKey, projects] of Object.entries(teams.projects?.perOperation ?? {})) {
      expect(operationKeys).toContain(operationKey)
      const keys = (teamsOf.get(operationKey) ?? []).map(team => team.key)
      for (const project of projects) for (const key of ('teams' in project ? project.teams ?? [] : [])) expect(keys, `project ${seedItemKey(project)}`).toContain(key)
    }

    for (const persona of config.personas ?? []) {
      if (persona.team === undefined) continue
      const matching = [...teamsOf.values()].flat().filter(team => team.key === persona.team || team.kind === persona.team)
      expect(matching.length, `persona ${persona.key}`).toBeGreaterThan(0)
      for (const team of matching) if (persona.teamRole !== undefined) expect(rolesOf(team.kind)).toContain(persona.teamRole)
    }
  })

  it('has a crew form that asks for a signed-in user and stores submissions', () => {
    const crew = crewSeedSettings.parse(modules.crew)
    const form = parseFormDefinition(crew.form)
    expect(form.access?.auth).toBe('user')
    expect(form.storage).toBe('db')
  })

  it('has help articles in every required language, with grants and checklists that exist', () => {
    const required = nuxtConfig.helpCenter.settings.requiredLocales
    const articles = (help.categories ?? []).flatMap(category => category.articles.map(article => ({ category, article })))
    for (const category of help.categories ?? []) checkGrants(category.grants as Array<string | Record<string, unknown>>)
    for (const { article } of articles) {
      checkGrants(article.grants as Array<string | Record<string, unknown>> | undefined)
      for (const locale of [...new Set([...required, ...config.locales ?? []])]) {
        expect(typeof article.title === 'string' || !!article.title[locale], `${article.key} title (${locale})`).toBe(true)
        expect(typeof article.body === 'string' || !!article.body[locale], `${article.key} body (${locale})`).toBe(true)
      }
    }
    const helpKeys = articles.filter(({ category }) => category.kind === 'help').map(({ article }) => article.key)
    for (const checklist of help.checklists ?? []) {
      checkGrants(checklist.grants as Array<string | Record<string, unknown>> | undefined)
      if (checklist.operation) expect(operationKeys).toContain(checklist.operation)
      for (const item of checklist.items) expect(helpKeys).toContain(typeof item === 'string' ? item : item.article)
    }
  })

  it('has shift settings that parse, with perks on seeded teams', () => {
    const shifts = shiftsSeedSettings.parse(modules.shifts)
    const keys = Object.values(teams.perOperation ?? {}).flat().map(item => seedItemKey(item))
    for (const perk of shifts.perks ?? []) if (perk.team) expect(keys).toContain(perk.team)
  })

  it('has inbox mailboxes the website\'s coordinators read, on channels it receives', () => {
    const inbox = inboxSeedSettings.parse(modules.inbox)
    for (const role of inbox.staffRoles) {
      expect(roles).toContain(role)
      expect(config.personas?.some(persona => persona.roles?.includes(role)), `a persona with staff role ${role}`).toBe(true)
    }
    if (inbox.hiddenRole) expect(inbox.staffRoles).toContain(inbox.hiddenRole)
    checkGrants(inbox.readers as Array<string | Record<string, unknown>> | undefined)
    // The website configures no mailboxes of its own, so the seeded keys cannot collide with one.
    expect(nuxtConfig.inbox.mailboxes).toEqual([])
    expect(inbox.mailboxes?.length).toBeGreaterThan(0)
    for (const mailbox of inbox.mailboxes ?? []) {
      checkGrants(mailbox.grants as Array<string | Record<string, unknown>>)
      if (mailbox.channels?.includes('email')) expect(Object.values(nuxtConfig.inbox.email.inbound)).toContain(true)
    }
  })

  it('has push shares between 0 and 1', () => {
    // `pushSeedSettings` lives in the push seed (server code), so the shares are checked here by hand.
    const push = (modules.push ?? {}) as Record<string, unknown>
    expect(Object.keys(push).every(key => key === 'devices' || key === 'revoked')).toBe(true)
    for (const value of Object.values(push)) expect(value).toBeGreaterThanOrEqual(0)
    for (const value of Object.values(push)) expect(value).toBeLessThanOrEqual(1)
  })
})
