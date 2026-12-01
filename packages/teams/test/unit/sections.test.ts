import { describe, expect, it } from 'vitest'
import { mergeTeamLadders, teamLadderIssues } from '../../src/runtime/utils/ladders'
import { createTeamLinks } from '../../src/runtime/utils/links'
import {
  DEFAULT_TEAM_SECTION,
  RESERVED_TEAM_SECTION_PATHS,
  projectPublicPages,
  teamPublicSections,
  teamSectionIssues,
  teamSectionOf,
  teamSectionPathOf,
  teamSections,
} from '../../src/runtime/utils/sections'

const ladders = mergeTeamLadders({
  bar: { roles: [{ key: 'volunteer', label: 'Volunteer' }] },
  workshop: { section: { path: 'workshops', label: 'Workshops' }, roles: [{ key: 'helper', label: 'Helper' }] },
  studio: { section: { path: 'workshops', label: 'Other workshops' }, roles: [{ key: 'helper', label: 'Helper' }] },
  festival: { section: { path: 'festivals', label: { en: 'Festivals' }, itemLabel: { en: 'Festival' } }, roles: [{ key: 'crew', label: 'Crew' }] },
})

describe('public sections', () => {
  it('puts a kind without a section in the default teams section, and a kind with one in its own', () => {
    expect(teamSectionOf(undefined)).toBe(DEFAULT_TEAM_SECTION)
    expect(teamSectionPathOf(ladders, 'bar')).toBe('teams')
    expect(teamSectionPathOf(ladders, 'default')).toBe('teams')
    expect(teamSectionPathOf(ladders, 'project')).toBe('teams')
    expect(teamSectionPathOf(ladders, 'workshop')).toBe('workshops')
    expect(teamSectionPathOf(ladders, 'unknown-kind')).toBe('teams')
  })

  it('lists each section once, teams first, the first definition\'s labels winning', () => {
    const sections = teamSections(ladders)
    expect(sections.map(section => section.path)).toEqual(['teams', 'workshops', 'festivals'])
    expect(sections[1]!.label).toBe('Workshops')
    expect(teamSections({}).map(section => section.path)).toEqual(['teams'])
  })

  it('gives each section a list and a team page, under a prefix, or none when the pages are off', () => {
    expect(teamPublicSections(ladders, true).map(section => [section.list, section.team])).toEqual([
      ['/teams', '/teams/:slug'], ['/workshops', '/workshops/:slug'], ['/festivals', '/festivals/:slug'],
    ])
    expect(teamPublicSections(ladders, '/crew/').map(section => section.list)).toEqual(['/crew/teams', '/crew/workshops', '/crew/festivals'])
    expect(teamPublicSections(ladders, false)).toEqual([])
  })

  it('puts the project pages at /projects, under the same prefix, or nowhere when the pages are off', () => {
    expect(projectPublicPages(true)).toEqual({ list: '/projects', project: '/projects/:slug' })
    expect(projectPublicPages(undefined)).toEqual({ list: '/projects', project: '/projects/:slug' })
    expect(projectPublicPages('/crew/')).toEqual({ list: '/crew/projects', project: '/crew/projects/:slug' })
    expect(projectPublicPages(false)).toBeNull()
  })

  it('refuses a malformed or reserved section path', () => {
    expect(teamSectionIssues({ path: 'workshops', label: 'Workshops' })).toEqual([])
    // `projects` is the project pages' own path.
    expect(RESERVED_TEAM_SECTION_PATHS).toContain('projects')
    expect(teamSectionIssues({ path: 'projects', label: 'Projects' })).toEqual(['The section path "projects" is reserved.'])
    expect(teamSectionIssues({ path: 'Bad Path', label: 'X' })).toHaveLength(1)
    expect(teamSectionIssues({ path: 'admin', label: 'X' })).toHaveLength(1)
    expect(teamSectionIssues({ path: 'api', label: 'X' })).toHaveLength(1)
    expect(teamLadderIssues({ section: { path: 'dashboard', label: 'X' }, roles: [{ key: 'a', label: 'A' }] })).toHaveLength(1)
  })

  it('builds public links from the section of the DTO', () => {
    const links = createTeamLinks({}, path => `/da${path}`, teamPublicSections(ladders, true))
    expect(links.publicTeam('workshops', 'garden')).toBe('/da/workshops/garden')
    expect(links.publicTeam(null, 'bar-1')).toBe('/da/teams/bar-1')
    expect(links.publicList('festivals')).toBe('/da/festivals')
    expect(links.publicList()).toBe('/da/teams')
    expect(createTeamLinks({}, path => path).publicTeam('teams', 'x')).toBeUndefined()
  })

  it('builds project links, public and staff', () => {
    const links = createTeamLinks({ adminProject: '/admin/projects/:id' }, path => `/da${path}`, [], projectPublicPages(true))
    expect(links.publicProjects()).toBe('/da/projects')
    expect(links.publicProject('fgr 2027')).toBe('/da/projects/fgr%202027')
    expect(links.adminProject('prj_1')).toBe('/da/admin/projects/prj_1')
    expect(links.adminProjects({ status: 'active' })).toBe('/da/admin/projects?status=active')
    expect(createTeamLinks({}, path => path).publicProject('x')).toBeUndefined()
  })
})
