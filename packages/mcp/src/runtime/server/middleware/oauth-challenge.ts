import { defineEventHandler, getRequestHeader, setResponseHeader, setResponseStatus } from 'h3'
import { getMcpOAuthScopes, getMcpProtectedResourceMetadataUrl, isMcpEndpointPath, useMcpOAuthConfig } from '../oauth'

const quote = (value: string) => `"${value.replace(/["\\]/g, '\\$&')}"`

/**
 * The MCP authorization challenge: a request to the MCP route that carries no credential at all answers `401` with
 * `WWW-Authenticate: Bearer resource_metadata="…", scope="…"`, which is what starts the sign-in in MCP clients; a bearer
 * token a resolver claimed but refused (expired, revoked, for another resource) answers `401 invalid_token`, so the
 * client refreshes or signs in again. Preflights (`OPTIONS`) and browser visits (the toolkit's redirect) pass, and so
 * does anonymous traffic with `requireAuth: false`. Registered after `@frigear-nu/auth`'s middleware, which resolved
 * the bearer already; `getAuth` reads the cookie session (and the user store) only when there is one.
 */
export default defineEventHandler(async (event) => {
  const config = useMcpOAuthConfig(event)
  if (!config.enabled || event.method === 'OPTIONS' || !isMcpEndpointPath(event.path, config)) return
  if (event.method === 'GET' && getRequestHeader(event, 'accept')?.includes('text/html')) return

  if (await getAuth(event)) return
  const rejected = event.context.authRejected === true
  if (!rejected && !config.requireAuth) return

  const params = [
    ...(rejected ? ['error="invalid_token"', 'error_description="The access token is invalid or expired."'] : []),
    `resource_metadata=${quote(getMcpProtectedResourceMetadataUrl(event, config))}`,
  ]
  const scopes = await getMcpOAuthScopes(config)
  if (scopes.length) params.push(`scope=${quote(scopes.join(' '))}`)

  setResponseStatus(event, 401)
  setResponseHeader(event, 'WWW-Authenticate', `Bearer ${params.join(', ')}`)
  setResponseHeader(event, 'Content-Type', 'application/json')
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return {
    jsonrpc: '2.0',
    error: { code: -32001, message: rejected ? 'The access token is invalid or expired.' : 'Authentication required: sign in to use this MCP server.' },
    id: null,
  }
})
