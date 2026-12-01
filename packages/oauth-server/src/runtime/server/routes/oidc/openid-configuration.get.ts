// OpenID Connect discovery; the same document as RFC 8414's `/.well-known/oauth-authorization-server`.
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'public, max-age=3600')
  return buildOAuthServerMetadata(event)
})
