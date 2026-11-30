import { defineEventHandler, getRequestURL, sendRedirect, setResponseHeader } from 'h3'
import { getMcpOAuthIssuer, useMcpOAuthConfig } from '../oauth'

/**
 * The toolkit's route-prefixed copies of the authorization server metadata (`/mcp/.well-known/oauth-authorization-server`,
 * `.../openid-configuration`), which it answers with 404 "OAuth is not configured": redirected to the issuer's own
 * document instead (`@frigear-nu/oauth-server`'s on this site, or the external authorization server's).
 */
export default defineEventHandler((event) => {
  const name = getRequestURL(event).pathname.endsWith('/openid-configuration') ? 'openid-configuration' : 'oauth-authorization-server'
  setResponseHeader(event, 'Access-Control-Allow-Origin', '*')
  setResponseHeader(event, 'Cache-Control', 'public, max-age=3600')
  const config = useMcpOAuthConfig(event)
  if (!config.authorizationServer) return sendRedirect(event, `/.well-known/${name}`, 307)
  const issuer = new URL(getMcpOAuthIssuer(event, config))
  // OpenID Connect discovery appends the well-known path to the issuer; RFC 8414 §3.1 puts it before the issuer's path.
  if (name === 'openid-configuration') return sendRedirect(event, `${issuer.href.replace(/\/+$/, '')}/.well-known/${name}`, 307)
  return sendRedirect(event, `${issuer.origin}/.well-known/${name}${issuer.pathname.replace(/\/+$/, '')}`, 307)
})
