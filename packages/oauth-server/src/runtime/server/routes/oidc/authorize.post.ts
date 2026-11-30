import { z } from 'zod'
import { apiError } from '@frigear-nu/module-kit/server'
import { oidc } from '../../../utils/api'
import { authorizeReauthenticationReason, authorizeRequestErrorRedirect, authorizeRequestQuery, authorizeRequestSchema, enforceOAuthAuthorizeRateLimit } from '../../utils/oauth-authorize'

const bodySchema = authorizeRequestSchema.extend({
  approved: z.boolean(),
  // The scopes the user left ticked on the consent screen: the approval grants no others. Leaving it out keeps them all.
  scopes: z.array(z.string().max(256)).max(200).optional(),
})

// The consent decision. Responds with the URL the browser has to navigate to (the application's callback with `code`,
// `state` and `iss` (RFC 9207), or `error=access_denied`). Approving a CIMD client writes its application row.
// An approval whose sign-in does not meet `prompt=login` or `max_age` (no sign-in since the request's re-authentication
// marker) goes back to `/oauth/authorize`, which asks the user to sign in. The code carries the session's sign-in time, the ID token's `auth_time`.
export default defineEventHandler(async (event) => {
  await enforceOAuthAuthorizeRateLimit(event)
  const userId = await requireSessionUserId(event)
  // JSON only: a form or `text/plain` body is what a cross-site page can send with the user's cookie.
  if (!/^application\/json\s*(?:;|$)/i.test(getRequestHeader(event, 'content-type') ?? '')) {
    throw apiError(415, 'unsupported_media_type', 'The consent decision must be sent as application/json.')
  }
  const { approved, scopes: kept, ...params } = await readValidatedBody(event, bodySchema.parse)
  const validated = await validateAuthorizeRequest(event, params)
  const { request, application, scope, resource, metadata } = validated
  const errorRedirect = authorizeRequestErrorRedirect(event, validated)
  if (errorRedirect) return { redirectUrl: errorRedirect }

  const redirect = new URL(request.redirect_uri)
  redirect.searchParams.set('state', request.state)
  redirect.searchParams.set('iss', getOAuthIssuer(event))

  if (!approved) {
    redirect.searchParams.set('error', 'access_denied')
    return { redirectUrl: redirect.toString() }
  }

  const { signedInAt } = await getUserSession(event)
  if (authorizeReauthenticationReason(request, signedInAt, await verifyOAuthReauthMarker(request))) {
    return { redirectUrl: `${oidc.authorize}${authorizeRequestQuery(request)}` }
  }

  const user = await requireOAuthUser(userId)
  await assertApplicationAccess(event, user, application)
  // A scope the user may not grant (the consent page showed it as unavailable) is dropped, not refused: the
  // application gets a token without it. So is one the user unticked.
  const authUser = await loadAuthUser(userId)
  if (!authUser) throw apiError(401, 'unauthorized', 'Unknown user.')
  const { granted: grantable } = await filterGrantableScopes(event, authUser, scope, { application })
  const granted = kept ? grantable.filter(name => kept.includes(name)) : grantable

  // The authorization code references the application: a CIMD client gets its row now, on consent.
  if (metadata) await upsertOAuthCimdApplication(metadata)
  const code = await createAuthorizationCode({
    application,
    userId,
    redirectUri: request.redirect_uri,
    scope: granted,
    scopeVersions: await consentedScopeVersions(event, granted),
    codeChallenge: request.code_challenge,
    nonce: request.nonce,
    resource,
    authTime: typeof signedInAt === 'number' ? new Date(signedInAt) : undefined,
  })
  redirect.searchParams.set('code', code)
  return { redirectUrl: redirect.toString() }
})
