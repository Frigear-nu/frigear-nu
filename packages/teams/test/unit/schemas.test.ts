import { describe, expect, it } from 'vitest'
import { projectInput, projectListQuery, projectMemberInput, projectMemberPatchSchema, projectPatchSchema, projectTeamInput, projectTeamPatchSchema, teamInput, teamLadderInput, teamMappingInput, teamRoleMatchSchema } from '../../src/runtime/server/utils/teams-schemas'
import { isTeamKindGrant, teamGrantSchema } from '../../src/runtime/utils/grants'

describe('schemas', () => {
  it('takes exactly one key in a match', () => {
    expect(teamRoleMatchSchema.safeParse({ role: 'supervisor' }).success).toBe(true)
    expect(teamRoleMatchSchema.safeParse({ plan: 'yearly' }).success).toBe(true)
    expect(teamRoleMatchSchema.safeParse({ role: 'a', plan: 'b' }).success).toBe(false)
    expect(teamRoleMatchSchema.safeParse({ permission: 'teams:manage' }).success).toBe(false)
    expect(teamRoleMatchSchema.safeParse({}).success).toBe(false)
  })

  it('takes except roles on a role match only, never the rule\'s own role', () => {
    expect(teamRoleMatchSchema.safeParse({ role: 'supervisor', except: ['admin'] }).success).toBe(true)
    expect(teamRoleMatchSchema.safeParse({ role: 'supervisor', except: ['supervisor'] }).success).toBe(false)
    expect(teamRoleMatchSchema.safeParse({ role: 'supervisor', except: [''] }).success).toBe(false)
    expect(teamRoleMatchSchema.safeParse({ plan: 'yearly', except: ['admin'] }).success).toBe(false)
  })

  it('keeps role keys and kinds lower case', () => {
    expect(teamMappingInput.safeParse({ ownerType: 'operation', ownerId: 'opr_1', match: { role: 'x' }, teamRole: 'Lead' }).success).toBe(false)
    expect(teamInput.safeParse({ ownerType: 'platform', kind: 'Bar', name: 'x' }).success).toBe(false)
    expect(teamInput.safeParse({ ownerType: 'platform', kind: 'bar', name: 'x' }).success).toBe(true)
  })

  it('needs a name in at least one language', () => {
    expect(teamInput.safeParse({ ownerType: 'platform', kind: 'bar', name: {} }).success).toBe(false)
    expect(teamInput.safeParse({ ownerType: 'platform', kind: 'bar', name: { en: ' ', da: 'Bar' } }).data?.name).toEqual({ da: 'Bar' })
  })

  it('validates a ladder body', () => {
    expect(teamLadderInput.safeParse({ roles: [{ key: 'a', label: 'A' }], leadFrom: 'a' }).success).toBe(true)
    expect(teamLadderInput.safeParse({ roles: [{ key: 'a', label: 'A' }, { key: 'a', label: 'B' }] }).success).toBe(false)
    expect(teamLadderInput.safeParse({ roles: [{ key: 'a', label: 'A' }], leadFrom: 'b' }).success).toBe(false)
  })

  it('validates a project: a name, a free slug pattern, the dates in order, and a patch without the owner', () => {
    expect(projectInput.safeParse({ ownerType: 'platform', name: 'FGR' }).success).toBe(true)
    expect(projectInput.safeParse({ ownerType: 'platform', name: {} }).success).toBe(false)
    expect(projectInput.safeParse({ ownerType: 'platform', name: 'x', slug: 'Bad Slug' }).success).toBe(false)
    expect(projectInput.safeParse({ ownerType: 'platform', name: 'x', slug: 'public' }).success).toBe(false)
    expect(projectInput.safeParse({ ownerType: 'platform', name: 'x', startsAt: '2027-06-02T00:00:00Z', endsAt: '2027-06-01T00:00:00Z' }).success).toBe(false)
    expect(projectInput.safeParse({ ownerType: 'platform', name: 'x', kind: 'bar' }).data).not.toHaveProperty('kind')
    expect(projectPatchSchema.safeParse({ ownerType: 'operation', name: 'y' }).data).toEqual({ name: 'y' })
    expect(projectListQuery.safeParse({ status: 'active' }).success).toBe(true)
    expect(projectListQuery.safeParse({ status: 'later' }).success).toBe(false)
  })

  it('validates project members: a user and a lead or member role', () => {
    expect(projectMemberInput.safeParse({ userId: 1, role: 'lead' }).success).toBe(true)
    expect(projectMemberInput.safeParse({ userId: 1, role: 'member' }).success).toBe(true)
    expect(projectMemberInput.safeParse({ userId: 1, role: 'chair' }).success).toBe(false)
    expect(projectMemberInput.safeParse({ userId: 0, role: 'lead' }).success).toBe(false)
    expect(projectMemberPatchSchema.safeParse({ showPublicly: true }).success).toBe(true)
    expect(projectMemberPatchSchema.safeParse({ role: 'boss' }).success).toBe(false)
  })

  it('validates a team on a project: a team id, an optional note, and a patch without the team', () => {
    expect(projectTeamInput.safeParse({ teamId: 'tem_1' }).success).toBe(true)
    expect(projectTeamInput.safeParse({ teamId: 'tem_1', note: { en: 'Runs the bar', da: ' ' } }).data?.note).toEqual({ en: 'Runs the bar' })
    expect(projectTeamInput.safeParse({ teamId: '' }).success).toBe(false)
    expect(projectTeamInput.safeParse({ note: 'x' }).success).toBe(false)
    expect(projectTeamPatchSchema.safeParse({ note: null, sort: 2 }).success).toBe(true)
    expect(projectTeamPatchSchema.safeParse({ teamId: 'tem_2' }).data).toEqual({})
  })
})

describe('teamGrantSchema', () => {
  it('takes one team or every team of a kind, never both', () => {
    expect(teamGrantSchema.safeParse({ kind: 'team', teamId: 'tem_1', minRole: 'lead' }).success).toBe(true)
    expect(teamGrantSchema.safeParse({ kind: 'team', teamKind: 'bar', minRole: 'lead' }).success).toBe(true)
    expect(teamGrantSchema.safeParse({ kind: 'team', teamId: 'tem_1', teamKind: 'bar', minRole: 'lead' }).success).toBe(false)
    expect(teamGrantSchema.safeParse({ kind: 'team', minRole: 'lead' }).success).toBe(false)
    expect(teamGrantSchema.safeParse({ kind: 'team', teamKind: '', minRole: 'lead' }).success).toBe(false)
    expect(teamGrantSchema.safeParse({ kind: 'team', teamKind: 'bar' }).success).toBe(false)
  })

  it('tells the two apart', () => {
    expect(isTeamKindGrant({ kind: 'team', teamKind: 'bar', minRole: 'lead' })).toBe(true)
    expect(isTeamKindGrant({ kind: 'team', teamId: 'tem_1', minRole: 'lead' })).toBe(false)
  })
})
