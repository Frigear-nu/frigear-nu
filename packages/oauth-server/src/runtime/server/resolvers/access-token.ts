import type { H3Event } from 'h3'
import type { AuthPrincipal } from '@frigear-nu/auth/utils'
import { parseScopeString } from '@frigear-nu/auth/utils'
import { isUnderResourcePath } from '../../utils'

/**
 * Lets an application call the API as the user who signed in to it: resolves an OAuth access
 * token (`at+jwt`) into a principal carrying the application (`client_id`), the granted scopes and the permissions
 * frozen in the token.
 *
 * The token's audience is the application (or the shared audience), so it is deliberately not matched against this
 * server: the application is the one holding the token. Except for a token issued for an RFC 8707 resource (its `aud`
 * is one of `oauthServer.resources`): it only works on requests under that resource's path (`/mcp`), and a dynamic
 * client's (CIMD, DCR) token only works that way. Anywhere else the token is claimed but refused (`authRejected`).
 * Everything else is re-checked on every request (the application is still active, the user still exists and may
 * still use it), so disabling an application or removing a role takes effect immediately instead of when the token
 * expires.
 */
export default async function resolveAccessToken(event: H3Event, token: string): Promise<AuthPrincipal | null> {
  const payload = await verifyAccessToken(event, token)
  if (!payload) return null

  const [application, oauthUser] = await Promise.all([
    getApplication(payload.client_id),
    getOAuthUser(Number(payload.sub)),
  ])
  if (!application || !oauthUser) return null

  const audience = Array.isArray(payload.aud) ? payload.aud : [payload.aud]
  const resources = getOAuthResources(event)
  const resource = audience.find(aud => resources.includes(aud))
  if (resource) {
    if (!isUnderResourcePath(getRequestURL(event).pathname, resource)) return null
  }
  else if (isOAuthDynamicSource(application.source)) return null

  if (!(await checkApplicationAccess(oauthUser, application, event)).allowed) return null

  const user = await loadAuthUser(oauthUser.id)
  if (!user) return null

  return {
    kind: 'oauth',
    user,
    scopes: parseScopeString(payload.scope),
    // Frozen at issue (step 4 checks it); tokens from before get theirs from their scopes (`resolveBearer`).
    ...(Array.isArray(payload.permissions) && { permissions: payload.permissions }),
    client: { id: application.id },
  }
}
