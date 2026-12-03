import type { TeamRow } from './teams'

/**
 * What a membership change records (`recordAction`): the team, under its name, for the member (`scopes`, who sees it in
 * the activity feed) and, unless `shared` is false, the team and its operation (a team an operation owns), with the
 * member's user id and `data`. Only an addition is shared; a change or a removal is for the member alone.
 */
export function teamsActionInput(team: TeamRow, userId: number, data: Record<string, unknown>, options: { shared?: boolean } = {}) {
  const shared = options.shared ?? true
  return {
    target: { type: 'team', id: team.id, label: team.name, path: recordPath('teams', 'adminTeam', team.id) },
    scopes: [
      ...(shared ? [{ type: 'team', id: team.id }] : []),
      ...(shared && team.ownerType === 'operation' && team.ownerId ? [{ type: 'operation', id: team.ownerId }] : []),
      { type: 'user', id: userId },
    ],
    data: { userId, ...data },
  }
}
