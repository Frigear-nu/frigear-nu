import { base64UrlToBytes, bytesToBase64Url, bytesToHex, deriveHkdfKey } from '@frigear-nu/module-kit/crypto'
import { APP_SECRET_MIN_LENGTH, resolveSecret } from '@frigear-nu/module-kit/secret'
import { notConfigured } from '@frigear-nu/module-kit/server'

// The printed number and the NFC UID of a wristband are kept encrypted (AES-GCM, `v1.<iv>.<ciphertext>`), bound to the
// operation and the field, so a value cannot be moved to another row or column. Uniqueness and lookups go through an
// HMAC of the normalised value (`numberHash`, `nfcUidHash`), keyed per operation. Both keys are derived from one secret:
// `operations.wristbandsKey` (`NUXT_OPERATIONS_WRISTBANDS_KEY`), else one derived from `NUXT_APP_SECRET`. Changing it
// makes every stored band unreadable. Auto-imported into Nitro, so every export is prefixed `operationWristband`.

/** The fields of a band that are encrypted. */
export type OperationWristbandSealedField = 'number' | 'nfcUid'

/** The two keys derived from the wristband secret: one encrypts, one hashes. */
export type OperationWristbandKeys = { seal: CryptoKey, hash: CryptoKey }

/** The `deriveSecret` purpose of the key derived from `appSecret`. */
const SECRET_PURPOSE = '@frigear-nu/operations:wristbands'
const SALT = '@frigear-nu/operations'

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const derived = new Map<string, Promise<OperationWristbandKeys>>()

/** The keys for a secret: HKDF-SHA-256 with an `info` of their own, so any secret string works. Cached per secret. */
export function deriveOperationWristbandKeys(secret: string): Promise<OperationWristbandKeys> {
  let keys = derived.get(secret)
  if (!keys) {
    keys = Promise.all([
      deriveHkdfKey(secret, { salt: SALT, info: 'operation_wristbands_seal' }, { name: 'AES-GCM', length: 256 }, ['encrypt', 'decrypt']),
      deriveHkdfKey(secret, { salt: SALT, info: 'operation_wristbands_hash' }, { name: 'HMAC', hash: 'SHA-256', length: 256 }, ['sign']),
    ]).then(([seal, hash]) => ({ seal, hash }))
    derived.set(secret, keys)
  }
  return keys
}

/** The 501 `not_configured` of the wristbands without a key. */
export const operationWristbandKeyMissing = () =>
  notConfigured(`Wristbands are not set up: set NUXT_APP_SECRET (or NUXT_OPERATIONS_WRISTBANDS_KEY, at least ${APP_SECRET_MIN_LENGTH} characters) on the server.`)

/**
 * The keys of the server's wristband secret: `operations.wristbandsKey` (`NUXT_OPERATIONS_WRISTBANDS_KEY`), else one
 * derived from `appSecret` (`NUXT_APP_SECRET`). 501 `not_configured` when neither is set, or the own key is shorter
 * than 32 characters.
 */
export async function operationWristbandKeys(): Promise<OperationWristbandKeys> {
  const own = (useRuntimeConfig() as { operations?: { wristbandsKey?: unknown } }).operations?.wristbandsKey
  const trimmed = typeof own === 'string' ? own.trim() : ''
  if (trimmed && trimmed.length < APP_SECRET_MIN_LENGTH) throw operationWristbandKeyMissing()
  const secret = await resolveSecret(SECRET_PURPOSE, trimmed)
  if (!secret) throw operationWristbandKeyMissing()
  return deriveOperationWristbandKeys(secret)
}

/** What a sealed value is bound to: its operation and its field. */
const additionalData = (operationId: string, field: OperationWristbandSealedField) => encoder.encode(`${operationId}\n${field}`)

/** Encrypts a value as `v1.<iv>.<ciphertext>`, bound to the operation and the field. */
export async function sealOperationWristbandValue(keys: OperationWristbandKeys, value: string, context: { operationId: string, field: OperationWristbandSealedField }): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: additionalData(context.operationId, context.field) }, keys.seal, encoder.encode(value))
  return `v1.${bytesToBase64Url(iv)}.${bytesToBase64Url(sealed)}`
}

/** Decrypts {@link sealOperationWristbandValue} output; `null` when it does not open (another key or context, tampered). */
export async function openOperationWristbandValue(keys: OperationWristbandKeys, sealed: string, context: { operationId: string, field: OperationWristbandSealedField }): Promise<string | null> {
  const [version, iv, data] = sealed.split('.')
  if (version !== 'v1' || !iv || !data) return null
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: base64UrlToBytes(iv), additionalData: additionalData(context.operationId, context.field) }, keys.seal, base64UrlToBytes(data))
    return decoder.decode(plain)
  }
  catch {
    return null
  }
}

/**
 * The lookup hash of a normalised value: HMAC-SHA-256 (hex) of the operation, the field and the value, so the same
 * number hashes differently at another operation. Stable for one key.
 */
export async function hashOperationWristbandValue(keys: OperationWristbandKeys, operationId: string, field: OperationWristbandSealedField, normalized: string): Promise<string> {
  const signature = await crypto.subtle.sign('HMAC', keys.hash, encoder.encode(`${operationId}\n${field}\n${normalized}`))
  return bytesToHex(signature)
}
