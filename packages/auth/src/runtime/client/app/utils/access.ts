import type { NuxtApp } from '#app'
import { $fetch } from '#imports'
import type { AccessDto } from '../../../utils/permissions'
import { accessFromAccessToken, loadIssuerAccess } from '../../utils/access'
import type { IssuerAccessRequest } from '../../utils/access'
import { getAuthClientRuntime, useAuthClientConfig } from './runtime'

/** `$authAccess()`: what the signed-in user may do, for the UI (`useAuthorization()` of `@frigear-nu/authorization`). */
export interface AuthClientAccess {
  (): Promise<AccessDto | null>
  /**
   * What the stored access token says (its `permissions` claim), without a request: the app's start does not have to
   * wait for the issuer. `null` signed out, and in resource mode, where the claim holds the issuer's permissions.
   */
  fromToken: () => Promise<AccessDto | null>
}

/**
 * Asks the issuer's `/api/auth/me/access` with the bearer access token, falling back to the token's `permissions`
 * claim (`loadIssuerAccess`). In resource mode the app's own server answers instead (its registry, its roles), with no
 * fallback: the token's claim holds the issuer's permissions, not this app's. Called directly with the token rather than through `$api`, so an issuer outside
 * `apiOrigins` still gets it and a refusal never signs the user out. `null` on the server (no tokens there).
 * UI only: the API checks every request itself.
 */
export function createAuthClientAccess(nuxtApp: NuxtApp): AuthClientAccess {
  const config = nuxtApp.runWithContext(() => useAuthClientConfig())
  const load = async () => {
    if (import.meta.server) return null
    const runtime = await nuxtApp.runWithContext(() => getAuthClientRuntime())
    return loadIssuerAccess({
      client: runtime.client,
      request: $fetch as unknown as IssuerAccessRequest,
      issuer: runtime.ownOrigin ?? runtime.rewriteUrl(config.issuer),
      claimFallback: !runtime.ownOrigin,
    })
  }
  const fromToken = async () => {
    if (import.meta.server) return null
    const runtime = await nuxtApp.runWithContext(() => getAuthClientRuntime())
    if (runtime.ownOrigin) return null
    const tokens = await runtime.client.getTokens()
    return accessFromAccessToken(tokens?.accessToken)
  }
  return Object.assign(load, { fromToken })
}
