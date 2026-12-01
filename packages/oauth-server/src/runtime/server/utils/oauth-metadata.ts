import type { H3Event } from 'h3'
import { oidc } from '../../utils/api'

/**
 * The authorization server's metadata: one document for OpenID Connect discovery (`/.well-known/openid-configuration`)
 * and RFC 8414 (`/.well-known/oauth-authorization-server`). With dynamic clients on it announces the registration
 * endpoint (DCR) and Client ID Metadata Documents; `none` stays among the authentication methods, which MCP clients
 * require before they use a metadata document. Every authorization response carries `iss` (RFC 9207).
 */
export async function buildOAuthServerMetadata(event: H3Event): Promise<Record<string, unknown>> {
  const issuer = getOAuthIssuer(event)
  const config = useOAuthConfig()
  // Dynamic clients need a resource for their tokens: without one they are not announced (and refused).
  const settings = getOAuthDynamicClientsConfig()
  const withResource = !!getOAuthDefaultResource(event)
  const dynamic = { dcr: settings.dcr && withResource, cimd: settings.cimd && withResource }
  return {
    issuer,
    authorization_endpoint: `${issuer}${oidc.authorize}`,
    token_endpoint: `${issuer}${oidc.token}`,
    userinfo_endpoint: `${issuer}${oidc.userinfo}`,
    revocation_endpoint: `${issuer}${oidc.revoke}`,
    introspection_endpoint: `${issuer}${oidc.introspect}`,
    introspection_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
    jwks_uri: `${issuer}${oidc.jwks}`,
    ...(dynamic.dcr ? { registration_endpoint: `${issuer}${oidc.register}` } : {}),
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['RS256'],
    scopes_supported: await listSupportedOAuthScopes(event),
    // `none`: public clients (native apps, SPAs, MCP clients) identify with `client_id` and PKCE only.
    token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post', 'none'],
    code_challenge_methods_supported: ['S256'],
    // OIDC re-authentication: `login` (and `max_age`) signs the user in again; `none` never shows a page.
    prompt_values_supported: ['none', 'login', 'consent'],
    claims_supported: ['sub', 'iss', 'aud', 'exp', 'iat', 'auth_time', 'nonce', 'name', 'picture', 'email', 'email_verified'],
    authorization_response_iss_parameter_supported: true,
    ...(dynamic.cimd ? { client_id_metadata_document_supported: true } : {}),
    // The languages `ui_locales` can pick, with i18n.
    ...(config.i18n ? { ui_locales_supported: config.i18n.locales } : {}),
  }
}
