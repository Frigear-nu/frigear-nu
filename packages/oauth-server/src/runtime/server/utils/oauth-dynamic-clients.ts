import { and, eq, gt, inArray, isNull, lt, notExists, or, sql } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'
import { inChunks } from '@frigear-nu/module-kit/server'
import type { OAuthClientRegistrationDto } from '../../../types'
import type { NormalizedDcrMetadata } from '../../utils'
import { dcrMetadataFingerprint, fallbackClientName, newId } from '../../utils'

type ApplicationRow = typeof schema.oauthApplications.$inferSelect

/** The RFC 7591 answer for a registered client: what it may use (public, PKCE), with its first registration time. */
export function toOAuthRegistrationDto(row: Pick<ApplicationRow, 'id' | 'name' | 'redirectUris' | 'loginUrl' | 'icon' | 'createdAt'>): OAuthClientRegistrationDto {
  return {
    client_id: row.id,
    client_id_issued_at: Math.floor(row.createdAt.getTime() / 1000),
    client_name: row.name,
    redirect_uris: row.redirectUris,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
    ...(row.loginUrl ? { client_uri: row.loginUrl } : {}),
    ...(row.icon && /^https:\/\//.test(row.icon) ? { logo_uri: row.icon } : {}),
  }
}

/** The SHA-256 hex of a DCR client's normalised metadata (`dcrMetadataFingerprint`). */
export async function oauthDcrMetadataHash(metadata: Pick<NormalizedDcrMetadata, 'redirectUris' | 'clientName'>): Promise<string> {
  return sha256Hex(dcrMetadataFingerprint(metadata))
}

/** The DCR client registered with this metadata before, if any (active or disabled by staff). */
export async function findOAuthDcrClient(metadataHash: string): Promise<ApplicationRow | null> {
  const table = schema.oauthApplications
  const [row] = await db.select().from(table).where(and(eq(table.metadataHash, metadataHash), eq(table.source, 'dcr'))).limit(1)
  return row ?? null
}

/**
 * Inserts a DCR client: public, unlisted, no owner, no wildcard scopes. Two identical registrations at once meet on the
 * unique `metadataHash`: the loser gets the winner's row.
 */
export async function insertOAuthDcrClient(metadata: NormalizedDcrMetadata, metadataHash: string): Promise<ApplicationRow> {
  const table = schema.oauthApplications
  const [row] = await db.insert(table).values({
    id: newId('dcr'),
    clientType: 'public',
    // A public client has no secret to hash; see `secretHash` in the schema.
    secretHash: await sha256Hex(generateSecret()),
    name: metadata.clientName || fallbackClientName(metadata.redirectUris),
    icon: metadata.logoUri,
    // Never a website: the callback derived from it would be a redirect URI nobody registered.
    websiteUrl: '',
    loginUrl: metadata.clientUri,
    redirectUris: metadata.redirectUris,
    allowedRoles: [],
    tags: [],
    wildcardScopes: false,
    ownerId: null,
    isActive: true,
    isListed: false,
    source: 'dcr',
    metadataHash,
  }).onConflictDoNothing().returning()
  if (row) return row
  const existing = await findOAuthDcrClient(metadataHash)
  if (!existing) throw new Error('The client registration could not be stored.')
  return existing
}

const LAST_USED_RESOLUTION = 60 * 60 * 1000

/** Records that the application exchanged a code or refreshed, at most once an hour (the idle cleanup reads it). */
export async function touchOAuthApplicationUse(application: { id: string, lastUsedAt?: Date | null }): Promise<void> {
  const now = Date.now()
  if (application.lastUsedAt && now - application.lastUsedAt.getTime() < LAST_USED_RESOLUTION) return
  const table = schema.oauthApplications
  const stale = new Date(now - LAST_USED_RESOLUTION)
  try {
    await db.update(table).set({ lastUsedAt: new Date(now) })
      .where(and(eq(table.id, application.id), or(isNull(table.lastUsedAt), lt(table.lastUsedAt, stale))))
  }
  catch (error) {
    // Bookkeeping only: a failure must not fail the token request.
    console.error('[oauth-server] could not record the application use:', error)
  }
}

export type DynamicClientCleanupResult = { unused: number, idle: number }

/**
 * Deletes dynamic clients (CIMD, DCR) nobody uses: ones that never got an authorization code or refresh token and are
 * older than `unusedTtl`, and ones without a live refresh token last used (or created) longer than `idleTtl` ago. Their
 * codes and tokens go with them. Clients of staff and config are never touched.
 */
export async function clearOAuthDynamicClients(now = new Date()): Promise<DynamicClientCleanupResult> {
  const config = getOAuthDynamicClientsConfig()
  const apps = schema.oauthApplications
  const codes = schema.oauthAuthorizationCodes
  const tokens = schema.oauthRefreshTokens
  const dynamic = inArray(apps.source, ['dcr', 'cimd'])

  const unused = await db.select({ id: apps.id }).from(apps).where(and(
    dynamic,
    lt(apps.createdAt, new Date(now.getTime() - config.unusedTtl * 1000)),
    notExists(db.select({ one: sql`1` }).from(codes).where(eq(codes.applicationId, apps.id))),
    notExists(db.select({ one: sql`1` }).from(tokens).where(eq(tokens.applicationId, apps.id))),
  ))
  const idleBefore = new Date(now.getTime() - config.idleTtl * 1000)
  const idle = await db.select({ id: apps.id }).from(apps).where(and(
    dynamic,
    or(lt(apps.lastUsedAt, idleBefore), and(isNull(apps.lastUsedAt), lt(apps.createdAt, idleBefore))),
    notExists(db.select({ one: sql`1` }).from(tokens).where(and(
      eq(tokens.applicationId, apps.id),
      isNull(tokens.revokedAt),
      gt(tokens.expiresAt, now),
    ))),
  ))

  const unusedIds = unused.map(row => row.id)
  const idleIds = idle.map(row => row.id).filter(id => !unusedIds.includes(id))
  const ids = [...unusedIds, ...idleIds]
  // One statement per chunk of ids: D1 binds at most 100 parameters.
  await inChunks(ids, part => db.delete(tokens).where(inArray(tokens.applicationId, part)).returning({ id: tokens.id }))
  await inChunks(ids, part => db.delete(codes).where(inArray(codes.applicationId, part)).returning({ id: codes.codeHash }))
  await inChunks(ids, part => db.delete(apps).where(and(inArray(apps.id, part), dynamic)).returning({ id: apps.id }))
  return { unused: unusedIds.length, idle: idleIds.length }
}
