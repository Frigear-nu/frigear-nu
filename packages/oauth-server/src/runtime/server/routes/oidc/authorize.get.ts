import { getQuery, getRequestURL, sendRedirect } from 'h3'
import { authorizeRequestErrorRedirect, enforceOAuthAuthorizeRateLimit, parseAuthorizeRequest } from '../../utils/oauth-authorize'

// Entry point of the authorization code flow (with PKCE). It validates the request, sends people who
// are not signed in to the login page (which returns here), checks that the user may use the
// application, and then hands over to the consent page. Unknown scopes are answered with an `invalid_scope` redirect, a
// resource this server does not serve with `invalid_target`. No state is kept on the server: the consent page and the
// approval re-validate the same parameters. A CIMD client's document is read (and cached) here, but nothing is written.
export default defineEventHandler(async (event) => {
  await enforceOAuthAuthorizeRateLimit(event)
  // Not `getValidatedQuery`: it would replace the message naming the bad parameters with h3's generic one.
  const query = parseAuthorizeRequest(getQuery(event))
  const validated = await validateAuthorizeRequest(event, query)
  // The client and its redirect URI are trusted now: an error goes back to it (RFC 6749 §4.1.2.1).
  const errorRedirect = authorizeRequestErrorRedirect(event, validated)
  if (errorRedirect) return sendRedirect(event, errorRedirect, 302)

  const url = getRequestURL(event)
  const session = await getUserSession(event)
  // The sign-in and consent pages open in the language the application asked for (`ui_locales`), when the app has it.
  if (!session.user) {
    return sendRedirect(event, `${localizeAuthorizePath(getSignInPath(), query)}?redirect=${encodeURIComponent(`${url.pathname}${url.search}`)}`, 302)
  }

  const user = await requireOAuthUser(await requireSessionUserId(event))
  await assertApplicationAccess(event, user, validated.application)

  return sendRedirect(event, `${localizeAuthorizePath(useOAuthConfig().authorizePath, query)}${url.search}`, 302)
})
