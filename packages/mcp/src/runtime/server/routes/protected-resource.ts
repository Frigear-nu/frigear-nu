import { defineEventHandler, setResponseHeader, setResponseStatus } from 'h3'
import { getMcpOAuthIssuer, getMcpOAuthResource, getMcpOAuthScopes, useMcpOAuthConfig } from '../oauth'

/**
 * Protected Resource Metadata (RFC 9728) of the MCP endpoint, at `/.well-known/oauth-protected-resource`, at the
 * path-suffixed `/.well-known/oauth-protected-resource/mcp` and at the toolkit's `/mcp/.well-known/...`. Registered for
 * GET, HEAD and OPTIONS, so it wins over the any-method 404 handlers `@nuxtjs/mcp-toolkit` puts on those paths. Public
 * and credential-free: any origin may read it.
 */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Access-Control-Allow-Origin', '*')
  setResponseHeader(event, 'Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
  if (event.method === 'OPTIONS') {
    setResponseHeader(event, 'Access-Control-Allow-Headers', 'content-type, mcp-protocol-version')
    setResponseStatus(event, 204)
    return ''
  }
  const config = useMcpOAuthConfig(event)
  setResponseHeader(event, 'Cache-Control', 'public, max-age=3600')
  setResponseHeader(event, 'Vary', 'Host')
  setResponseHeader(event, 'Content-Type', 'application/json')
  const scopes = await getMcpOAuthScopes(config)
  return {
    resource: getMcpOAuthResource(event, config),
    // MCP clients use the first entry only; ChatGPT requires it to equal the authorization server's `issuer`.
    authorization_servers: [getMcpOAuthIssuer(event, config)],
    ...(scopes.length ? { scopes_supported: scopes } : {}),
    bearer_methods_supported: ['header'],
    ...(config.name ? { resource_name: config.name } : {}),
  }
})
