// The seed password fallback, framework free so it can be unit tested. The server side (`server/seed/password.ts`)
// picks the source.

/** What the fallback password is derived for: the HMAC message, so the value is used for nothing else. */
export const SEED_PASSWORD_PURPOSE = 'frigear-seed-password'

/** The length of the derived password. */
export const SEED_PASSWORD_LENGTH = 20

const toBase64Url = (bytes: Uint8Array) => {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * The seed password derived from the app secret: `base64url(HMAC-SHA256(secret, 'frigear-seed-password'))`, cut to
 * 20 characters. Stable for one secret, different for every other, and the secret cannot be recovered from it.
 */
export async function deriveSeedPassword(secret: string): Promise<string> {
  if (!secret) throw new Error('[@frigear-nu/auth] deriveSeedPassword needs a secret.')
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(SEED_PASSWORD_PURPOSE))
  return toBase64Url(new Uint8Array(signature)).slice(0, SEED_PASSWORD_LENGTH)
}
