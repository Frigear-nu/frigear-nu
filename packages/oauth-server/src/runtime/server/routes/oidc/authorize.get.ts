import { getQuery, getRequestURL, sendRedirect } from 'h3'
import {
  authorizeContinuationQuery,
  authorizeErrorRedirect,
  authorizePromptValues,
  authorizeReauthenticationReason,
  authorizeRequestErrorRedirect,
  enforceOAuthAuthorizeRateLimit,
  parseAuthorizeRequest,
} from '../../utils/oauth-authorize'

// Entry point of the authorization code flow (with PKCE). It validates the request, sends people who
// are not signed in to the login page (which returns here), checks that the user may use the
// application, and then hands over to the consent page. Unknown scopes are answered with an `invalid_scope` redirect, a
// resource this server does not serve with `invalid_target`. No state is kept on the server: the consent page and the
// approval re-validate the same parameters. A CIMD client's document is read (and cached) here, but nothing is written.
//
// OIDC `prompt` and `max_age`: `prompt=login`, or a sign-in older than `max_age` seconds, signs the user out and sends
// them to the login page; they come back without both, so the continued request does not ask again. `prompt=none`
// shows no page: `login_required` without a usable sign-in, `consent_required` otherwise (consent is always asked).
export default defineEventHandler(async (event) => {
  await enforceOAuthAuthorizeRateLimit(event)
  // Not `getValidatedQuery`: it would replace the message naming the bad parameters with h3's generic one.
  const query = parseAuthorizeRequest(getQuery(event))
  const validated = await validateAuthorizeRequest(event, query)
  // The client and its redirect URI are trusted now: an error goes back to it (RFC 6749 §4.1.2.1).
  const errorRedirect = authorizeRequestErrorRedirect(event, validated)
  if (errorRedirect) return sendRedirect(event, errorRedirect, 302)

  const issuer = getOAuthIssuer(event)
  const prompt = authorizePromptValues(query)
  const silent = prompt.has('none')
  if (silent && prompt.size > 1) {
    return sendRedirect(event, authorizeErrorRedirect(query, 'invalid_request', 'prompt=none cannot be combined with other prompt values.', issuer), 302)
  }

  const url = getRequestURL(event)
  const session = await getUserSession(event)
  // A session past its lifetime, or ended elsewhere, is no sign-in (`getAuth` clears it).
  const signedIn = !!session.user && (await getAuth(event))?.kind === 'session'
  const reauthenticate = signedIn ? authorizeReauthenticationReason(query, session.signedInAt) : null
  if (!signedIn || reauthenticate) {
    if (silent) return sendRedirect(event, authorizeErrorRedirect(query, 'login_required', 'The user has to sign in.', issuer), 302)
    // A shared device must not keep the previous user's session behind the sign-in page, and a login page that turns
    // signed-in visitors away would send them straight back here.
    if (signedIn) await clearUserSession(event)
    // The sign-in about to happen meets `prompt=login` and `max_age`: the request continues without them, or it would
    // ask again after every sign-in.
    const search = prompt.has('login') || query.max_age !== undefined ? authorizeContinuationQuery(url.search) : url.search
    // The sign-in and consent pages open in the language the application asked for (`ui_locales`), when the app has it.
    return sendRedirect(event, `${localizeAuthorizePath(getSignInPath(), query)}?redirect=${encodeURIComponent(`${url.pathname}${search}`)}`, 302)
  }

  const user = await requireOAuthUser(await requireSessionUserId(event))
  await assertApplicationAccess(event, user, validated.application)
  if (silent) return sendRedirect(event, authorizeErrorRedirect(query, 'consent_required', 'The user has to approve the application.', issuer), 302)

  return sendRedirect(event, `${localizeAuthorizePath(useOAuthConfig().authorizePath, query)}${url.search}`, 302)
})
