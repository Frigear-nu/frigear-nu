import { describe, expect, it } from 'vitest'
import { DEFAULT_TEAM_KIND, DEFAULT_TEAM_LADDERS, PROJECT_TEAM_KIND, isLeadRole, ladderKeys, mergeTeamLadders, teamKindLabel, teamKindLabelText, teamLadderIssues, teamRoleRank, titleCaseTeamKey } from '../../src/runtime/utils/ladders'
import { translate } from '../../src/runtime/utils'

const bar = ['volunteer', 'bartender', 'lead', 'coordinator']

describe('ladders', () => {
  it('ships the generic and the project ladder, member then lead, led from lead, with labels', () => {
    expect(Object.keys(DEFAULT_TEAM_LADDERS)).toEqual([DEFAULT_TEAM_KIND, PROJECT_TEAM_KIND])
    for (const kind of [DEFAULT_TEAM_KIND, PROJECT_TEAM_KIND]) {
      const ladder = DEFAULT_TEAM_LADDERS[kind]!
      expect(ladderKeys(ladder)).toEqual(['member', 'lead'])
      expect(ladder.leadFrom).toBe('lead')
      expect(ladder.roles.every(role => typeof role.label === 'object' && role.label.en && role.label.da)).toBe(true)
      expect(ladder.label).toMatchObject({ en: expect.any(String), da: expect.any(String) })
      expect(ladder.description).toMatchObject({ en: expect.any(String), da: expect.any(String) })
    }
  })

  it('labels a kind with the ladder\'s label, else its key title-cased', () => {
    const tr = (value: Parameters<typeof translate>[0]) => translate(value, 'da', 'en')
    expect(teamKindLabel(DEFAULT_TEAM_LADDERS[PROJECT_TEAM_KIND], PROJECT_TEAM_KIND, tr)).toBe('Projekt')
    expect(teamKindLabel({ label: { en: 'Bar' } }, 'bar', tr)).toBe('Bar')
    expect(teamKindLabel(undefined, 'first-aid', tr)).toBe('First aid')
    expect(teamKindLabel({ label: { en: ' ' } }, 'bar_team', tr)).toBe('Bar team')
    expect(teamKindLabelText(undefined, 'firstaid')).toBe('Firstaid')
    expect(teamKindLabelText({ label: { en: 'Bar', da: 'Bar' } }, 'bar')).toEqual({ en: 'Bar', da: 'Bar' })
    expect(titleCaseTeamKey('')).toBe('')
  })

  it('compares roles on a ladder', () => {
    expect(teamRoleRank(bar, 'volunteer')).toBe(0)
    expect(teamRoleRank(bar, 'coordinator')).toBe(3)
    expect(teamRoleRank(bar, 'medic')).toBe(-1)
    expect(teamRoleRank(undefined, 'lead')).toBe(-1)
  })

  it('leads from the ladder\'s leadFrom and up', () => {
    expect(isLeadRole(bar, 'lead', 'lead')).toBe(true)
    expect(isLeadRole(bar, 'coordinator', 'lead')).toBe(true)
    expect(isLeadRole(bar, 'bartender', 'lead')).toBe(false)
    expect(isLeadRole(bar, 'lead', null)).toBe(false)
    expect(isLeadRole(bar, 'medic', 'lead')).toBe(false)
    expect(isLeadRole(bar, 'lead', 'medic')).toBe(false)
  })

  it('validates a ladder', () => {
    expect(teamLadderIssues(DEFAULT_TEAM_LADDERS[DEFAULT_TEAM_KIND]!)).toEqual([])
    expect(teamLadderIssues({ roles: [] })).toHaveLength(1)
    expect(teamLadderIssues({ roles: [{ key: 'A', label: 'A' }] })).toHaveLength(1)
    expect(teamLadderIssues({ roles: [{ key: 'a', label: 'A' }, { key: 'a', label: 'A' }] })).toHaveLength(1)
    expect(teamLadderIssues({ roles: [{ key: 'a', label: 'A' }], leadFrom: 'b' })).toHaveLength(1)
  })

  it('merges the option over the defaults, a kind in the option replacing the default one', () => {
    const merged = mergeTeamLadders({ default: { roles: [{ key: 'crew', label: 'Crew' }] }, firstaid: { roles: [{ key: 'helper', label: 'Helper' }] } })
    expect(Object.keys(merged)).toEqual(['default', 'project', 'firstaid'])
    expect(ladderKeys(merged.default)).toEqual(['crew'])
    expect(mergeTeamLadders(undefined)).toEqual(DEFAULT_TEAM_LADDERS)
  })
})
