import type { SeedPhoneConfig } from './types'

const PREFIX = '[@frigear-nu/module-kit] seed:'

/** Domains reserved for examples and tests (RFC 2606, RFC 6761): mail to them can never reach anyone. */
const RESERVED_DOMAIN = /(?:^|\.)(?:test|example|invalid|localhost)$|^example\.(?:com|net|org)$/i

/** Whether an email's domain is reserved, so the address can never be delivered. */
export function isReservedEmail(email: string): boolean {
  const at = email.lastIndexOf('@')
  if (at < 1) return false
  return RESERVED_DOMAIN.test(email.slice(at + 1))
}

/** Throws unless `domain` is reserved (`example.test`, `*.test`, `*.example`, `*.invalid`, `example.{com,net,org}`). */
export function assertReservedEmailDomain(domain: string): void {
  if (!RESERVED_DOMAIN.test(domain)) {
    throw new Error(`${PREFIX} the email domain "${domain}" is not reserved; use example.test (or *.test, *.example, *.invalid, example.com/net/org).`)
  }
}

const DANISH = new Map(Object.entries({ æ: 'ae', ø: 'oe', å: 'aa', ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' }))

/** `Jens Østergaard` → `jens.oestergaard`: lowercase, Danish letters spelled out, other accents dropped. */
export function emailLocalPart(name: string): string {
  const spelled = [...name.trim().toLowerCase()].map(char => DANISH.get(char) ?? char).join('')
  const local = spelled.normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
  return local || 'user'
}

/** Throws unless the phone settings can only produce undialable numbers. */
export function assertPhoneConfig(phone: SeedPhoneConfig): void {
  if (!/^\+\d{1,3}$/.test(phone.prefix)) throw new Error(`${PREFIX} phone.prefix "${phone.prefix}" must be + and 1 to 3 digits.`)
  if (!/^\d+$/.test(phone.undialable)) throw new Error(`${PREFIX} phone.undialable must be digits.`)
  const digits = phone.digits ?? 8
  if (!Number.isInteger(digits) || digits <= phone.undialable.length || digits > 15) {
    throw new Error(`${PREFIX} phone.digits must be longer than phone.undialable and at most 15.`)
  }
}

/** Digits of a phone number, `+` kept. */
const compact = (value: string) => value.replace(/[^\d+]/g, '')

/** Whether `value` is a number `phone` could have produced: the prefix, then the undialable digits. */
export function isSeedPhone(value: string, phone: SeedPhoneConfig): boolean {
  const expected = `${phone.prefix}${phone.undialable}`
  const digits = compact(value)
  return digits.startsWith(expected) && digits.length === phone.prefix.length + (phone.digits ?? 8)
}

/** Formats national digits in pairs: `+45 01 23 45 67`. */
export function formatSeedPhone(prefix: string, national: string): string {
  return `${prefix} ${national.match(/.{1,2}/g)!.join(' ')}`
}

/** NuxtHub's resolved database settings (`runtimeConfig.hub.db`). */
export interface SeedDatabaseTarget {
  dialect?: string
  driver?: string
  connection?: { url?: string, connectionString?: string, dataDir?: string, [key: string]: unknown }
}

const LOCAL_HOST = /^(?:localhost|127(?:\.\d{1,3}){3}|\[?::1\]?|[\w.-]+\.localhost)$/i

/**
 * Whether the database is on this machine: a `file:` (or in-memory) sqlite, PGlite, or Postgres on `localhost`,
 * `127.0.0.1`, `::1` or `*.localhost`. D1 is never local here, also not in development.
 */
export function isLocalDatabase(target: SeedDatabaseTarget | undefined): boolean {
  if (!target) return false
  const driver = target.driver ?? ''
  if (driver === 'pglite') return true
  if (['better-sqlite3', 'bun-sqlite', 'node-sqlite', 'libsql'].includes(driver)) {
    const url = target.connection?.url
    if (driver !== 'libsql' && !url) return true
    return typeof url === 'string' && (url.startsWith('file:') || url === ':memory:')
  }
  if (['postgres-js', 'node-postgres'].includes(driver)) {
    const url = target.connection?.url || target.connection?.connectionString
    if (typeof url !== 'string' || !url) return false
    try {
      return LOCAL_HOST.test(new URL(url).hostname)
    }
    catch {
      return false
    }
  }
  return false
}

/** What the runtime guard looks at. */
export interface SeedTargetInput {
  /** `import.meta.dev`. */
  dev: boolean
  /** `runtimeConfig.hub.db`. */
  database?: SeedDatabaseTarget
  /** `runtimeConfig.previewDeployment`. */
  previewDeployment?: unknown
  /** The site config's `indexable`; `undefined` when unknown. */
  indexable?: boolean
}

/**
 * Why the seed may not run against this target, or `undefined` when it may: a development server on a local database,
 * or a preview deployment (`runtimeConfig.previewDeployment`) whose site is explicitly not indexable.
 */
export function seedTargetRefusal(input: SeedTargetInput): string | undefined {
  if (input.dev) {
    return isLocalDatabase(input.database)
      ? undefined
      : 'the development server is not on a local database (a file: sqlite, PGlite or Postgres on localhost).'
  }
  if (input.previewDeployment !== true) return 'this is not a preview deployment (runtimeConfig.previewDeployment).'
  if (input.indexable !== false) return 'the site is indexable, or its site config does not say it is not (site.indexable: false).'
  return undefined
}
