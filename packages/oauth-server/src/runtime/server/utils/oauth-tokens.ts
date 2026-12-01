import { SignJWT, createLocalJWKSet, jwtVerify } from 'jose'
import type { H3Event } from 'h3'
import type { OAuthApplication, OAuthUser } from '../../../types'

type TokenInput = {
  event: H3Event
  user: OAuthUser
  application: OAuthApplication
  scope: string[]
  roles: string[]
}

async function sign(event: H3Event, userId: number, claims: Record<string, unknown>, options: { typ: string, ttl: number, audience: string | string[] }) {
  const config = useOAuthConfig()
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', typ: options.typ, kid: config.keyId })
    .setIssuer(getOAuthIssuer(event))
    .setSubject(String(userId))
    .setAudience(options.audience)
    .setIssuedAt()
    .setExpirationTime(`${options.ttl}s`)
    .setJti(crypto.randomUUID())
    .sign(await getSigningKey())
}

/**
 * A bare access token (RFC 9068: `sub`, `scope`, `client_id`, `jti`), its `permissions` (what the granted scopes stand
 * for, within the user's permissions when it was issued: frozen, the resource servers' and this server's step 4) plus
 * whatever `oauth:claims` adds. Header `typ` is `at+jwt`. Its `aud` is the grant's RFC 8707 `resource` when it has one
 * (the token is only accepted there), else the shared `accessTokenAudience` when one is configured (the services
 * accepting it), else the application.
 */
export async function signAccessToken(input: TokenInput & { permissions: string[], resource?: string | null }): Promise<string> {
  const { permissions, resource, ...rest } = input
  const claims = await buildClaims({ ...rest, tokenType: 'access_token', issuer: getOAuthIssuer(input.event) })
  return sign(input.event, input.user.id, {
    ...claims,
    scope: input.scope.join(' '),
    client_id: input.application.id,
    permissions,
  }, { typ: 'at+jwt', ttl: useOAuthConfig().accessTokenTtl, audience: resource || (getAccessTokenAudience() ?? input.application.id) })
}

/** An OIDC ID token with the profile claims of the granted scopes, `nonce` and `auth_time`. */
export async function signIdToken(input: TokenInput & { nonce?: string | null, authTime: Date }): Promise<string> {
  const claims = await buildClaims({ ...input, tokenType: 'id_token', issuer: getOAuthIssuer(input.event) })
  return sign(input.event, input.user.id, {
    ...claims,
    auth_time: Math.floor(input.authTime.getTime() / 1000),
    ...(input.nonce ? { nonce: input.nonce } : {}),
  }, { typ: 'JWT', ttl: useOAuthConfig().accessTokenTtl, audience: input.application.id })
}

export type AccessTokenPayload = {
  sub: string
  aud: string | string[]
  scope: string
  client_id: string
  exp?: number
  iat?: number
  iss?: string
  /** Frozen at issue; missing in tokens issued before permissions were frozen. */
  permissions?: string[]
} & Record<string, unknown>

/** Verifies signature, expiry, issuer and the `at+jwt` type of an access token. Returns `null` when invalid. */
export async function verifyAccessToken(event: H3Event, token: string): Promise<AccessTokenPayload | null> {
  try {
    // Picks the key by `kid`, so tokens signed before a rotation verify until their key is dropped.
    const { payload } = await jwtVerify(token, createLocalJWKSet(await getJwks()), {
      issuer: getOAuthIssuer(event),
      algorithms: ['RS256'],
      typ: 'at+jwt',
    })
    if (typeof payload.sub !== 'string' || typeof payload.client_id !== 'string') return null
    if (payload.permissions !== undefined && !(Array.isArray(payload.permissions) && payload.permissions.every(item => typeof item === 'string'))) return null
    return payload as unknown as AccessTokenPayload
  }
  catch {
    return null
  }
}
