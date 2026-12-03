import type { TeamRow } from './teams'

/**
 * What a membership change records (`recordAction`): the team, under its name, for the team, its operation (a team an
 * operation owns) and the member (`scopes`, who sees it in the activity feed), with the member's user id and `data`.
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
