import type { H3Event } from 'h3'
import { db, schema } from '@nuxthub/db'
import { desc, eq } from 'drizzle-orm'
import { apiError, isoDate, notConfigured } from '@frigear-nu/module-kit/server'
import { resolveSecret } from '@frigear-nu/module-kit/secret'
import { bytesToHex } from '@frigear-nu/module-kit/crypto'
import type { userTermsAcceptances as TermsTable } from '../../db/terms.sqlite'
import type { users as TermsUsersColumns } from '../../db/terms-users.sqlite'
import type {
  UserTermsAcceptanceDto,
  UserTermsStatusDto,
  UsersPublicTerms,
  UsersTermsAcceptedContext,
  UsersTermsRuntimeConfig,
  UsersTermsSource,
} from '../../../types'

// Terms acceptance (`users.terms`): the current terms, a user's status, and recording an acceptance (a history row and
// the latest on the user). Auto-imported into Nitro, so every export is prefixed `users` / `toUserTerms`. The table and
// the column only exist with `users.terms`; nothing here touches them without it.

/** The `users` columns and the history table that `users.terms` adds (the generated schema has them only then). */
type TermsSchema = {
  users: typeof schema.users & Pick<typeof TermsUsersColumns, 'acceptedTermsVersion'>
  userTermsAcceptances: typeof TermsTable
}
const termsSchema = () => schema as unknown as TermsSchema

/** The User-Agent is stored cut to this many characters. */
export const USERS_TERMS_USER_AGENT_MAX_LENGTH = 512

/** The terms config (`users.terms`), or `null` when the host does not track terms. */
export function usersTermsConfig(event?: H3Event): UsersTermsRuntimeConfig | null {
  return (useRuntimeConfig(event) as { users?: { terms?: UsersTermsRuntimeConfig | null } }).users?.terms ?? null
}

/** The public part of the config: what the app and the status route show. */
function publicTerms(config: UsersTermsRuntimeConfig): UsersPublicTerms {
  return { version: config.version, url: config.url, ...(config.privacyUrl ? { privacyUrl: config.privacyUrl } : {}) }
}

/** A locale of the terms files: `locale` when it has a file, else the first file's (the text the site falls back to). */
export function usersTermsLocale(config: UsersTermsRuntimeConfig, locale: string | null | undefined): string {
  if (locale && Object.hasOwn(config.hashes, locale)) return locale
  // `en-GB` reads the `en` file when there is one.
  const base = locale?.split('-')[0]
  if (base && Object.hasOwn(config.hashes, base)) return base
  return Object.keys(config.hashes)[0]!
}

let ipKey: { secret: string, key: Promise<CryptoKey> } | undefined

/** A keyed hash (HMAC-SHA-256, hex) of the request's IP address, or `null` without an address or a secret. */
export async function usersIpHash(event: H3Event): Promise<string | null> {
  const ip = getRequestIP(event, { xForwardedFor: true })
  if (!ip) return null
  // `NUXT_APP_SECRET`, derived for this purpose only: the hash cannot be recomputed without the server's secret.
  const secret = await resolveSecret('@frigear-nu/users:terms-ip')
  if (!secret) return null
  if (ipKey?.secret !== secret) {
    ipKey = { secret, key: crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']) }
  }
  const signature = await crypto.subtle.sign('HMAC', await ipKey.key, new TextEncoder().encode(`users:terms:ip:${ip}`))
  return bytesToHex(signature)
}

/** The signed-in user's terms: the current version, their latest acceptance and whether it is the current one. */
export async function usersTermsStatus(event: H3Event | undefined, userId: number): Promise<UserTermsStatusDto> {
  const config = usersTermsConfig(event)
  if (!config) throw notConfigured('Terms are not tracked here (`users.terms`).')
  const { users } = termsSchema()
  const [row] = await db.select({ acceptedAt: users.acceptedTermsAt, version: users.acceptedTermsVersion })
    .from(users).where(eq(users.id, userId)).limit(1)
  const accepted = row?.version && row.acceptedAt ? { version: row.version, acceptedAt: isoDate(row.acceptedAt) } : null
  return { current: publicTerms(config), accepted, upToDate: accepted?.version === config.version }
}

/**
 * Records that `userId` accepted the current terms in `locale` (one of the files, else the fallback): a history row with
 * the file's hash, the time, a keyed hash of the IP address and the User-Agent (without `event`: none), then the latest
 * on the user. Fires
 * `users:terms:accepted`. The server sets everything but the locale.
 */
export async function usersRecordTermsAcceptance(
  event: H3Event | undefined,
  userId: number,
  input: { locale?: string | null, source: UsersTermsSource, acceptedAt?: number },
): Promise<UsersTermsAcceptedContext> {
  const config = usersTermsConfig(event)
  if (!config) throw notConfigured('Terms are not tracked here (`users.terms`).')
  const locale = usersTermsLocale(config, input.locale)
  // `acceptedAt` only for an acceptance given elsewhere (`source: 'oauth'`, the time of the `terms` claim).
  const acceptedAt = input.acceptedAt ?? Date.now()
  const userAgent = event ? getRequestHeader(event, 'user-agent')?.slice(0, USERS_TERMS_USER_AGENT_MAX_LENGTH) || null : null
  const ipHash = event ? await usersIpHash(event) : null
  const { users, userTermsAcceptances } = termsSchema()

  // Two statements, not a batch (both dialects): the history row first, so the user never shows a version without one.
  await db.insert(userTermsAcceptances).values({
    userId,
    version: config.version,
    locale,
    contentHash: config.hashes[locale]!,
    acceptedAt,
    source: input.source,
    ipHash,
    userAgent,
  })
  await db.update(users)
    .set({ acceptedTermsAt: acceptedAt, acceptedTermsVersion: config.version })
    .where(eq(users.id, userId))

  const context: UsersTermsAcceptedContext = { userId, version: config.version, acceptedAt, source: input.source }
  await useNitroApp().hooks.callHook('users:terms:accepted', context)
  return context
}

/**
 * 403 `terms_outdated` unless `userId` accepted the current terms. For routes that must not go on without them (a
 * purchase). Does nothing when the host does not track terms.
 */
export async function usersRequireAcceptedTerms(event: H3Event, userId: number): Promise<void> {
  if (!usersTermsConfig(event)) return
  const status = await usersTermsStatus(event, userId)
  if (!status.upToDate) {
    throw apiError(403, 'terms_outdated', 'Accept the current terms first.', { version: status.current.version, url: status.current.url })
  }
}

/** A user's acceptances, newest first (the admin history). */
export async function usersTermsHistory(userId: number): Promise<UserTermsAcceptanceDto[]> {
  const { userTermsAcceptances: table } = termsSchema()
  const rows = await db.select().from(table).where(eq(table.userId, userId)).orderBy(desc(table.acceptedAt), desc(table.id))
  return rows.map(toUserTermsAcceptanceDto)
}

/** Removes a deleted user's history (`users:deleted`): the table has no foreign key. */
export async function usersDeleteTermsHistory(userId: number): Promise<void> {
  const { userTermsAcceptances: table } = termsSchema()
  await db.delete(table).where(eq(table.userId, userId))
}

/** One history row as the admin route returns it. */
export function toUserTermsAcceptanceDto(row: typeof TermsTable.$inferSelect): UserTermsAcceptanceDto {
  return {
    id: row.id,
    version: row.version,
    locale: row.locale,
    contentHash: row.contentHash,
    acceptedAt: isoDate(row.acceptedAt),
    source: row.source,
    ipHash: row.ipHash ?? null,
    userAgent: row.userAgent ?? null,
  }
}
