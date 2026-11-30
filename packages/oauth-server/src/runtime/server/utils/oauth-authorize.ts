import { z } from 'zod'
import type { H3Event } from 'h3'
import { badRequest, forbidden, localizePath, pickLocale } from '@frigear-nu/module-kit/server'
import type { OAuthApplication, OAuthClientMetadata, OAuthUser } from '../../../types'
import { isAllowedRedirectHost, resolveScope, validateRedirectUri } from '../../utils'

/** The authorization request parameters (query on GET, body on POST). */
export const authorizeRequestSchema = z.object({
  client_id: z.string().min(1),
  redirect_uri: z.string().min(1),
  response_type: z.literal('code'),
  state: z.string().min(1).max(2048),
  code_challenge: z.string().min(43).max(128),
  code_challenge_method: z.literal('S256'),
  scope: z.string().max(1024).optional(),
  nonce: z.string().max(512).optional(),
  // OIDC: the languages the application would like the sign-in and consent pages in, most preferred first. Only a hint:
  // a malformed one is dropped rather than failing the request.
  ui_locales: z.string().max(256).optional().catch(undefined),
  // RFC 8707: the resource the tokens are for (`/mcp` of this site, for MCP clients). One per request.
  resource: z.string().max(2048).optional(),
  // OIDC: `none` (no page may be shown), `login` (sign in again, even with a session) and `consent`, space-separated.
  // Values this server does not know (`select_account`) are ignored, as OIDC allows.
  prompt: z.string().max(256).optional(),
  // OIDC: the most seconds since the user last signed in; an older sign-in has to be done again (`0` = always).
  max_age: z.union([z.number().int().min(0), z.string().regex(/^\d{1,10}$/).transform(Number)]).optional(),
  // This server's re-authentication marker (`createOAuthReauthMarker`), added on the way to the login page.
  reauth: z.string().max(256).optional(),
})

export type AuthorizeRequest = z.infer<typeof authorizeRequestSchema>

/**
 * Parses the authorization request parameters (a query or a body). Failures are a
 * plain 400 `bad_request` naming the bad parameters, because the redirect URI cannot be trusted to carry them yet.
 */
export function parseAuthorizeRequest(input: unknown): AuthorizeRequest {
  const parsed = authorizeRequestSchema.safeParse(input)
  if (!parsed.success) throw badRequest(`Invalid authorization request: ${parsed.error.issues.map(issue => `${issue.path.join('.')} ${issue.message}`).join(', ')}`)
  return parsed.data
}

export type ValidatedAuthorizeRequest = {
  request: AuthorizeRequest
  application: OAuthApplication
  /** The requested scopes this server knows (the defaults when none were requested). */
  scope: string[]
  /** Requested scopes this server does not know: the request is answered with `invalid_scope`. */
  unknown: string[]
  /** RFC 8707: the resource the tokens will be for (`null`: none, `aud` stays the shared audience or the client). */
  resource: string | null
  /** Why the requested resource is refused (`invalid_target`), once the redirect URI is trusted. */
  invalidTarget?: string
  /** A CIMD client's metadata (its row is only written on consent). */
  metadata?: OAuthClientMetadata
}

/**
 * The client of an authorization request: an application row, or for a `client_id` that is a Client ID Metadata
 * Document URL the application its (cached) document stands for, over its row when one exists.
 */
async function loadAuthorizeClient(event: H3Event, clientId: string): Promise<{ application: OAuthApplication | null, metadata?: OAuthClientMetadata }> {
  if (!isOAuthCimdClientId(clientId)) return { application: await getApplication(clientId) }
  const metadata = await getOAuthClientMetadata(event, clientId)
  const row = await getApplication(clientId)
  // Only a CIMD row may stand behind a URL id.
  if (row && row.source !== 'cimd') return { application: null }
  return { application: toOAuthCimdApplication(metadata, row), metadata }
}

/**
 * Validates a parsed authorization request: known, active client and an allowed redirect URI (PKCE with S256 is
 * enforced by the schema). Failures are plain HTTP errors because the redirect URI cannot be trusted yet. Unknown
 * scopes are returned (`unknown`) for the caller to redirect with `invalid_scope`, a refused resource (`invalidTarget`)
 * with `invalid_target`, now that the redirect URI is trusted. A dynamic client (CIMD, DCR) also needs its kind turned
 * on, may use `http://localhost` on any port, and a DCR client's redirect must still be on the allowlist.
 */
export async function validateAuthorizeRequest(event: H3Event, request: AuthorizeRequest): Promise<ValidatedAuthorizeRequest> {
  const { application, metadata } = await loadAuthorizeClient(event, request.client_id)
  if (!application || !application.isActive) throw badRequest('Unknown or disabled application.')
  const dynamic = isOAuthDynamicSource(application.source)
  if (dynamic && !isOAuthDynamicSourceEnabled(application.source)) throw badRequest('Unknown or disabled application.')
  const valid = validateRedirectUri(request.redirect_uri, {
    ...application,
    callbackPath: useOAuthConfig().callbackPath,
    allowNativeRedirects: application.clientType === 'public',
    allowLocalhost: dynamic,
  }) && (application.source !== 'dcr' || isAllowedRedirectHost(request.redirect_uri, getOAuthDynamicClientsConfig().allowedHosts))
  if (!valid) throw badRequest('The redirect_uri is not allowed for this application.')

  const catalog = await getOAuthScopeCatalog(event)
  const { scope, unknown } = resolveScope(request.scope, name => isKnownOAuthScope(name, catalog))
  const target = resolveOAuthRequestResource(event, application, request.resource)
  return {
    request,
    application,
    scope,
    unknown,
    resource: 'resource' in target ? target.resource : null,
    ...('error' in target ? { invalidTarget: target.error } : {}),
    ...(metadata ? { metadata } : {}),
  }
}

/**
 * The redirect back to the application with an RFC 6749 §4.1.2.1 error (and the request's `state`). Pass the `issuer`
 * to add `iss` (RFC 9207), as every authorization response of this server does.
 */
export function authorizeErrorRedirect(request: AuthorizeRequest, error: string, description?: string, issuer?: string): string {
  const redirect = new URL(request.redirect_uri)
  redirect.searchParams.set('error', error)
  if (description) redirect.searchParams.set('error_description', description)
  redirect.searchParams.set('state', request.state)
  if (issuer) redirect.searchParams.set('iss', issuer)
  return redirect.toString()
}

/** The `invalid_scope` redirect for unknown scopes (with `iss` when the `issuer` is given). */
export function invalidScopeRedirect(request: AuthorizeRequest, unknown: readonly string[], issuer?: string): string {
  return authorizeErrorRedirect(request, 'invalid_scope', `Unknown scope: ${unknown.join(' ')}`, issuer)
}

/**
 * The redirect an invalid authorization request gets once its client and redirect URI are trusted: `invalid_scope` for
 * unknown scopes, `invalid_target` for a refused resource (RFC 8707), else `null`. With `iss` (RFC 9207).
 */
export function authorizeRequestErrorRedirect(event: H3Event, validated: Pick<ValidatedAuthorizeRequest, 'request' | 'unknown' | 'invalidTarget'>): string | null {
  const issuer = getOAuthIssuer(event)
  if (validated.unknown.length) return invalidScopeRedirect(validated.request, validated.unknown, issuer)
  if (validated.invalidTarget) return authorizeErrorRedirect(validated.request, 'invalid_target', validated.invalidTarget, issuer)
  return null
}

/** The OIDC `prompt` values of a request (`none`, `login`, `consent`, ...), each once. */
export function authorizePromptValues(request: Pick<AuthorizeRequest, 'prompt'>): Set<string> {
  return new Set((request.prompt ?? '').split(' ').filter(Boolean))
}

/**
 * Why the request cannot use the current sign-in (OIDC re-authentication): `prompt=login`, or a sign-in older than
 * `max_age` seconds (`max_age=0` always). `signedInAt` is the session's sign-in time (epoch milliseconds, stamped by
 * `@frigear-nu/auth`); a session without it counts as too old. `reauthAt` is the time in the request's verified
 * re-authentication marker (`reauth`, `verifyOAuthReauthMarker`): a sign-in since then meets both, so the request
 * continues after that sign-in instead of asking again. `null` when the sign-in is good for the request.
 */
export function authorizeReauthenticationReason(request: Pick<AuthorizeRequest, 'prompt' | 'max_age'>, signedInAt: unknown, reauthAt: number | null = null, now = Date.now()): 'prompt_login' | 'max_age' | null {
  const login = authorizePromptValues(request).has('login')
  if (!login && request.max_age === undefined) return null
  if (reauthAt !== null && typeof signedInAt === 'number' && signedInAt >= reauthAt) return null
  if (login) return 'prompt_login'
  if (typeof signedInAt !== 'number' || now - signedInAt > (request.max_age ?? 0) * 1000) return 'max_age'
  return null
}

/** The query of an authorization request (a URL's `search`) with its re-authentication `marker` set. */
export function authorizeReauthQuery(search: string, marker: string): string {
  const params = new URLSearchParams(search)
  params.set('reauth', marker)
  return `?${params}`
}

/** The authorization endpoint's query for a request (the parameters it was sent with, as strings). */
export function authorizeRequestQuery(request: AuthorizeRequest): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(request)) {
    if (value !== undefined && value !== null) params.set(key, String(value))
  }
  return `?${params}`
}

/** Counts an authorization request per client IP (`rateLimit.authorize`); `429` past it. */
export async function enforceOAuthAuthorizeRateLimit(event: H3Event): Promise<void> {
  const limits = useOAuthConfig().rateLimit
  await enforceAuthCustomRateLimit(event, { key: 'oauth:authorize', max: limits.authorize, windowSeconds: limits.windowSeconds })
}

/** Throws 403 unless the user may use the application (role check, active, `oauth:application:access`). */
export async function assertApplicationAccess(event: H3Event, user: OAuthUser, application: OAuthApplication): Promise<void> {
  const access = await checkApplicationAccess(user, application, event)
  if (!access.allowed) throw forbidden(access.reason ?? 'You do not have access to this application.')
}

/** Where to send people who are not signed in: the configured path or the `@frigear-nu/auth` login page. */
export function getSignInPath(): string {
  const config = useRuntimeConfig()
  return config.oauthServer.signInPath || getLoginPath()
}

/**
 * The language the application asked for (`ui_locales`): the first of them this app's i18n has (`en-GB` counts as
 * `en`). `null` without i18n or when none matches.
 */
export function authorizeUiLocale(request: Pick<AuthorizeRequest, 'ui_locales'>): string | null {
  const i18n = useOAuthConfig().i18n
  return i18n ? pickLocale(request.ui_locales, i18n.locales) : null
}

/**
 * A path of this site in the language the application asked for (`authorizeUiLocale`): with its locale prefix, the way
 * `useLocaleLink().localize` builds links in the app. Anything that is not a site path stays as it is.
 */
export function localizeAuthorizePath(path: string, request: Pick<AuthorizeRequest, 'ui_locales'>): string {
  if (!path.startsWith('/') || path.startsWith('//')) return path
  return localizePath(path, authorizeUiLocale(request), useOAuthConfig().i18n)
}
