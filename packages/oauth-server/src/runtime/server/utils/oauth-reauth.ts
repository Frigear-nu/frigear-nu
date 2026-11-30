import { hmacSha256Hex, verifyHmacSha256Hex } from '@frigear-nu/module-kit/crypto'
import { resolveSecret } from '@frigear-nu/module-kit/secret'
import type { AuthorizeRequest } from './oauth-authorize'

// The re-authentication marker (`reauth`) of an authorization request that asked for a fresh sign-in (`prompt=login`,
// `max_age`): `<epoch ms>.<HMAC>`, the time the user was sent to the login page, signed together with the request's
// client, redirect URI, state and PKCE challenge. A sign-in since that time meets the request, so it continues after the
// sign-in instead of asking again; the session the user had stays until a sign-in replaces it. Kept in the URL, so no
// state is kept on the server, and bound to the request, so it cannot be moved to another one or backdated.

type MarkedRequest = Pick<AuthorizeRequest, 'client_id' | 'redirect_uri' | 'state' | 'code_challenge'>

async function oauthReauthSecret(): Promise<string> {
  const config = useRuntimeConfig()
  const secret = await resolveSecret('@frigear-nu/oauth-server:reauth', (config.session as { password?: unknown } | undefined)?.password)
  if (!secret) throw new Error('[@frigear-nu/oauth-server] prompt=login and max_age need NUXT_APP_SECRET (32+ characters).')
  return secret
}

const markedData = (request: MarkedRequest, at: number) =>
  JSON.stringify([request.client_id, request.redirect_uri, request.state, request.code_challenge, at])

/** A re-authentication marker for `request`, sent to the login page at `at` (epoch milliseconds). */
export async function createOAuthReauthMarker(request: MarkedRequest, at = Date.now()): Promise<string> {
  return `${at}.${await hmacSha256Hex(await oauthReauthSecret(), markedData(request, at))}`
}

/** The time in the request's re-authentication marker (`reauth`), when it is this server's for this request; else `null`. */
export async function verifyOAuthReauthMarker(request: MarkedRequest & Pick<AuthorizeRequest, 'reauth'>): Promise<number | null> {
  const match = /^(\d{1,15})\.([0-9a-f]{64})$/.exec(request.reauth ?? '')
  if (!match) return null
  const at = Number(match[1])
  return await verifyHmacSha256Hex(await oauthReauthSecret(), markedData(request, at), match[2]!) ? at : null
}
