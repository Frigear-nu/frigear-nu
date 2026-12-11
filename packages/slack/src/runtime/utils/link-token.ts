import { base64UrlToBytes, bytesToBase64Url, hmacSha256Hex, timingSafeEqual } from '@frigear-nu/module-kit/crypto'

/** Who asked to link: a Slack user of a workspace. */
export type SlackLinkClaims = {
  teamId: string
  slackUserId: string
  enterpriseId?: string
  /** A random id, so a token works once. */
  nonce: string
  /** Expiry, epoch seconds. */
  exp: number
}

/** How long a connect button's link works. */
export const SLACK_LINK_TOKEN_TTL_SECONDS = 15 * 60

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const sign = (secret: string, payload: string) => hmacSha256Hex(`slack-link:${secret}`, payload)

/** A signed, short-lived token for `GET <routeBase>/link?token=...`. */
export async function createSlackLinkToken(
  secret: string,
  input: { teamId: string, slackUserId: string, enterpriseId?: string },
  now = Date.now(),
): Promise<string> {
  if (!secret) throw new Error('[@frigear-nu/slack] A secret is required to sign link tokens.')
  const claims: SlackLinkClaims = {
    teamId: input.teamId,
    slackUserId: input.slackUserId,
    ...(input.enterpriseId ? { enterpriseId: input.enterpriseId } : {}),
    nonce: bytesToBase64Url(crypto.getRandomValues(new Uint8Array(12))),
    exp: Math.floor(now / 1000) + SLACK_LINK_TOKEN_TTL_SECONDS,
  }
  const payload = bytesToBase64Url(encoder.encode(JSON.stringify(claims)))
  return `${payload}.${await sign(secret, payload)}`
}

/** The claims of a valid, unexpired token, or `null`. It does not check that the nonce is unused. */
export async function verifySlackLinkToken(secret: string, token: string | null | undefined, now = Date.now()): Promise<SlackLinkClaims | null> {
  if (!secret || typeof token !== 'string' || token.length > 2048) return null
  const [payload, signature, ...rest] = token.split('.')
  if (!payload || !signature || rest.length) return null
  if (!timingSafeEqual(signature, await sign(secret, payload))) return null
  try {
    const claims = JSON.parse(decoder.decode(base64UrlToBytes(payload))) as Partial<SlackLinkClaims>
    if (typeof claims.teamId !== 'string' || typeof claims.slackUserId !== 'string' || typeof claims.nonce !== 'string' || typeof claims.exp !== 'number') return null
    if (claims.enterpriseId !== undefined && typeof claims.enterpriseId !== 'string') return null
    if (claims.exp * 1000 < now) return null
    return claims as SlackLinkClaims
  }
  catch {
    return null
  }
}
