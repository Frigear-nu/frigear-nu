// RFC 8414 authorization server metadata (also at the path-suffixed `/.well-known/oauth-authorization-server/<path>`
// that MCP clients try); the same document as OpenID Connect discovery.
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'public, max-age=3600')
  return buildOAuthServerMetadata(event)
})
