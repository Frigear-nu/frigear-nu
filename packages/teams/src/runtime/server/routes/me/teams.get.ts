import myTeams from '../../preload/my-teams'

// The caller's team roles on every owner: explicit memberships first, then the mapped ones (`source`), with each
// team's name and the role's ladder label. Works for cookie sessions and tokens with `teams` / `teams:read`.
export default defineEventHandler(myTeams)
