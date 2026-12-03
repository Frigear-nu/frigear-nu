import type { TeamRow } from './teams'

/**
 * What a membership change records (`recordAction`): the team, under its name, in the team and its operation (a team an
 * operation owns) and about the member (`scopes`), with the member's user id and `data`. The activity feed shows it to
 * the member only: membership changes are not shared with the group (`share` of the catalogue).
 */
export function teamsActionInput(team: TeamRow, userId: number, data: Record<string, unknown>) {
  return {
    target: { type: 'team', id: team.id, label: team.name, path: recordPath('teams', 'adminTeam', team.id) },
    scopes: [
      { type: 'team', id: team.id },
      ...(team.ownerType === 'operation' && team.ownerId ? [{ type: 'operation', id: team.ownerId }] : []),
      { type: 'user', id: userId },
    ],
    data: { userId, ...data },
  }
}
