import { useRuntimeConfig } from 'nitropack/runtime'
import { deriveSeedPassword } from '../utils/seed-password'

/** The one password every seeded user shares, and where it came from. */
export interface AuthSeedPassword {
  password: string
  /**
   * `true` when it was derived from `NUXT_APP_SECRET` (no `FRIGEAR_SEED_PASSWORD`): nobody knows it yet, so the admin
   * who seeded is shown it once. Never log it.
   */
  derived: boolean
}

// An env var outside the `NUXT_` namespace, so no runtime config key: read from `process.env`, and on Cloudflare
// Workers from the request's bindings (`globalThis.__env__`, set by Nitro), since `process.env` may be empty there.
function envPassword(): string {
  const fromProcess = typeof process !== 'undefined' ? process.env?.FRIGEAR_SEED_PASSWORD : undefined
  const fromBindings = (globalThis as { __env__?: Record<string, unknown> }).__env__?.FRIGEAR_SEED_PASSWORD
  for (const value of [fromProcess, fromBindings]) {
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

/**
 * The seed password: `FRIGEAR_SEED_PASSWORD`, else one derived from `NUXT_APP_SECRET` (`deriveSeedPassword`). Throws
 * when neither is set: the seed never falls back to a password written in code. Auto-imported only in builds that get
 * the seed (`isSeedEnabled`).
 */
export async function authSeedPassword(): Promise<AuthSeedPassword> {
  const own = envPassword()
  if (own) return { password: own, derived: false }
  const secret = (useRuntimeConfig() as { appSecret?: unknown }).appSecret
  if (typeof secret === 'string' && secret.trim()) return { password: await deriveSeedPassword(secret.trim()), derived: true }
  throw new Error('[@frigear-nu/auth] Seeding users needs a password: set FRIGEAR_SEED_PASSWORD, or NUXT_APP_SECRET to derive one.')
}
