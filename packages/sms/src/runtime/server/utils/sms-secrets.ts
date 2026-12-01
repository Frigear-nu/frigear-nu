import { base64UrlToBytes, bytesToBase64Url, deriveHkdfKey } from '@frigear-nu/module-kit/crypto'
import { resolveSecret } from '@frigear-nu/module-kit/secret'
import { notConfigured } from '@frigear-nu/module-kit/server'
import type { SmsRuntimeConfig } from '../../../types'

// The secrets of database providers are sealed with AES-GCM under a key from `NUXT_SMS_SECRET_KEY`, else one derived
// from `NUXT_APP_SECRET`. Bound to the provider id, so a sealed value cannot be moved to another row.

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const keys = new Map<string, Promise<CryptoKey>>()

const deriveKey = (secret: string): Promise<CryptoKey> => {
  let key = keys.get(secret)
  if (!key) {
    key = deriveHkdfKey(secret, { salt: '@frigear-nu/sms', info: 'sms_provider_secrets' }, { name: 'AES-GCM', length: 256 }, ['encrypt', 'decrypt'])
    keys.set(secret, key)
  }
  return key
}

/** The key, or `null` when neither `NUXT_SMS_SECRET_KEY` nor `NUXT_APP_SECRET` is set. */
async function smsSecretsKey(): Promise<CryptoKey | null> {
  const config = useRuntimeConfig().sms as SmsRuntimeConfig
  const secret = await resolveSecret('@frigear-nu/sms:provider-secrets', config.secretKey)
  return secret ? deriveKey(secret) : null
}

/** Seals the secret settings of a provider as `v1.<iv>.<ciphertext>`; 501 `not_configured` without a key. */
export async function smsSealSecrets(providerId: string, secrets: Record<string, string>): Promise<string> {
  const key = await smsSecretsKey()
  if (!key) throw notConfigured('Storing provider secrets needs NUXT_SMS_SECRET_KEY or NUXT_APP_SECRET (32+ characters).')
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(providerId) }, key, encoder.encode(JSON.stringify(secrets)))
  return `v1.${bytesToBase64Url(iv)}.${bytesToBase64Url(sealed)}`
}

/** Opens `smsSealSecrets` output; `null` when it does not open (no key, another key, another provider, tampered). */
export async function smsOpenSecrets(providerId: string, sealed: string | null): Promise<Record<string, string> | null> {
  if (!sealed) return {}
  const [version, iv, data] = sealed.split('.')
  if (version !== 'v1' || !iv || !data) return null
  const key = await smsSecretsKey()
  if (!key) return null
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: base64UrlToBytes(iv), additionalData: encoder.encode(providerId) }, key, base64UrlToBytes(data))
    const parsed = JSON.parse(decoder.decode(plain)) as unknown
    if (!parsed || typeof parsed !== 'object') return null
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
  }
  catch {
    return null
  }
}
