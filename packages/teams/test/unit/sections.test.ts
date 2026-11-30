import { describe, expect, it } from 'vitest'
import { DEFAULT_TEAM_LADDERS, mergeTeamLadders, teamLadderIssues } from '../../src/runtime/utils/ladders'
import { createTeamLinks } from '../../src/runtime/utils/links'
import {
  DEFAULT_TEAM_SECTION,
  teamPublicSections,
  teamSectionIssues,
  teamSectionOf,
  teamSectionPathOf,
  teamSections,
} from '../../src/runtime/utils/sections'

const ladders = mergeTeamLadders({
  bar: { roles: [{ key: 'volunteer', label: 'Volunteer' }] },
  workshop: { section: { path: 'projects', label: 'Other projects' }, roles: [{ key: 'helper', label: 'Helper' }] },
  festival: { section: { path: 'festivals', label: { en: 'Festivals' }, itemLabel: { en: 'Festival' } }, roles: [{ key: 'crew', label: 'Crew' }] },
})

describe('public sections', () => {
  it('puts a kind without a section in the default teams section, and the shipped project kind in projects', () => {
    expect(teamSectionOf(undefined)).toBe(DEFAULT_TEAM_SECTION)
    expect(teamSectionPathOf(ladders, 'bar')).toBe('teams')
    expect(teamSectionPathOf(ladders, 'default')).toBe('teams')
    expect(teamSectionPathOf(ladders, 'project')).toBe('projects')
    expect(teamSectionPathOf(ladders, 'workshop')).toBe('projects')
    expect(teamSectionPathOf(ladders, 'unknown-kind')).toBe('teams')
    expect(DEFAULT_TEAM_LADDERS.project!.section).toMatchObject({ path: 'projects', label: { en: 'Projects', da: 'Projekter' }, itemLabel: { en: 'Project', da: 'Projekt' } })
  })

  it('lists each section once, teams first, the first definition\'s labels winning', () => {
    const sections = teamSections(ladders)
    expect(sections.map(section => section.path)).toEqual(['teams', 'projects', 'festivals'])
    expect(sections[1]!.label).toEqual({ en: 'Projects', da: 'Projekter' })
    expect(teamSections({}).map(section => section.path)).toEqual(['teams'])
  })

  it('gives each section a list and a team page, under a prefix, or none when the pages are off', () => {
    expect(teamPublicSections(ladders, true).map(section => [section.list, section.team])).toEqual([
      ['/teams', '/teams/:slug'], ['/projects', '/projects/:slug'], ['/festivals', '/festivals/:slug'],
    ])
    expect(teamPublicSections(ladders, '/crew/').map(section => section.list)).toEqual(['/crew/teams', '/crew/projects', '/crew/festivals'])
    expect(teamPublicSections(ladders, false)).toEqual([])
  })

  it('refuses a malformed or reserved section path', () => {
    expect(teamSectionIssues({ path: 'projects', label: 'Projects' })).toEqual([])
    expect(teamSectionIssues({ path: 'Bad Path', label: 'X' })).toHaveLength(1)
    expect(teamSectionIssues({ path: 'admin', label: 'X' })).toHaveLength(1)
    expect(teamSectionIssues({ path: 'api', label: 'X' })).toHaveLength(1)
    expect(teamLadderIssues({ section: { path: 'dashboard', label: 'X' }, roles: [{ key: 'a', label: 'A' }] })).toHaveLength(1)
  })

  it('builds public links from the section of the DTO', () => {
    const links = createTeamLinks({}, path => `/da${path}`, teamPublicSections(ladders, true))
    expect(links.publicTeam('projects', 'garden')).toBe('/da/projects/garden')
    expect(links.publicTeam(null, 'bar-1')).toBe('/da/teams/bar-1')
    expect(links.publicList('festivals')).toBe('/da/festivals')
    expect(links.publicList()).toBe('/da/teams')
    expect(createTeamLinks({}, path => path).publicTeam('teams', 'x')).toBeUndefined()
  })
})
