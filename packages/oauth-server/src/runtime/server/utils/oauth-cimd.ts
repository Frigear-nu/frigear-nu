import type { H3Event } from 'h3'
import { db, schema } from '@nuxthub/db'
import { badRequest } from '@frigear-nu/module-kit/server'
import { kv } from '#oauth-server/kv'
import type { OAuthApplication, OAuthClientMetadata } from '../../../types'
import { fetchClientMetadataDocument, isAllowedMetadataUrl, isClientMetadataUrl, validateClientMetadataDocument } from '../../utils'

// Client ID Metadata Documents: a `client_id` that is an https URL serving the client's metadata. The document is fetched
// on demand and cached (NuxtHub KV, else memory); the application row (id = the URL) is only written when a user
// consents, so anonymous authorization requests never write to the database.

type CachedMetadata = { metadata: OAuthClientMetadata, fetchedAt: number }

/** The in-memory cache when there is no KV (and in front of it): a few hundred documents per instance. */
const memory = new Map<string, CachedMetadata & { expiresAt: number }>()
const MEMORY_LIMIT = 500

const cacheKey = async (url: string) => `oauth-server:cimd:${(await sha256Hex(url)).slice(0, 40)}`

async function readCache(url: string): Promise<CachedMetadata | null> {
  const local = memory.get(url)
  if (local && local.expiresAt > Date.now()) return local
  if (local) memory.delete(url)
  if (!kv) return null
  try {
    const stored = await kv.get<CachedMetadata>(await cacheKey(url))
    return stored?.metadata?.clientId === url ? stored : null
  }
  catch (error) {
    console.error('[oauth-server] client metadata cache failed:', error)
    return null
  }
}

async function writeCache(url: string, entry: CachedMetadata, ttl: number): Promise<void> {
  if (memory.size >= MEMORY_LIMIT) memory.delete(memory.keys().next().value!)
  // With KV the instance keeps it a few minutes at most, so a document that changed is read again soon everywhere.
  memory.set(url, { ...entry, expiresAt: Date.now() + (kv ? Math.min(ttl, 300) : ttl) * 1000 })
  if (!kv) return
  try {
    await kv.set(await cacheKey(url), entry, { ttl })
  }
  catch (error) {
    console.error('[oauth-server] client metadata cache failed:', error)
  }
}

/** Whether `clientId` names a Client ID Metadata Document this server reads (`dynamicClients.cimd` on). */
export function isOAuthCimdClientId(clientId: string): boolean {
  return getOAuthDynamicClientsConfig().cimd !== false && isClientMetadataUrl(clientId)
}

/**
 * The metadata of a CIMD client: from the cache, else fetched (counted per client IP, `rateLimit.metadataFetch`) and
 * validated. The URL's host must be on `dynamicClients.allowedHosts`. Failures are 400 `bad_request` naming the problem.
 */
export async function getOAuthClientMetadata(event: H3Event, url: string): Promise<OAuthClientMetadata> {
  if (!isAllowedMetadataUrl(url, getOAuthDynamicClientsConfig().allowedHosts)) throw badRequest('This client is not allowed to sign in here.')
  const cached = await readCache(url)
  if (cached) return cached.metadata
  const limits = useOAuthConfig().rateLimit
  await enforceAuthCustomRateLimit(event, { key: 'oauth:cimd-fetch', max: limits.metadataFetch, windowSeconds: limits.windowSeconds })
  let metadata: OAuthClientMetadata
  let ttl: number
  try {
    const fetched = await fetchClientMetadataDocument(url)
    metadata = validateClientMetadataDocument(fetched.document, url)
    ttl = fetched.ttl
  }
  catch (error) {
    throw badRequest((error as Error).message)
  }
  await writeCache(url, { metadata, fetchedAt: Date.now() }, ttl)
  return metadata
}

/**
 * The application a CIMD client stands for: built from its metadata, over its row when a user consented before (the row
 * keeps what staff decide: whether it is active, its id and dates). Never written here.
 */
export function toOAuthCimdApplication(metadata: OAuthClientMetadata, row: OAuthApplication | null): OAuthApplication {
  const now = new Date()
  return {
    id: metadata.clientId,
    clientType: 'public',
    name: metadata.name,
    description: null,
    icon: metadata.logoUri,
    priority: 0,
    websiteUrl: null,
    loginUrl: metadata.clientUri,
    previewUrlPattern: null,
    redirectUris: metadata.redirectUris,
    allowedRoles: [],
    tags: [],
    wildcardScopes: false,
    ownerId: null,
    isActive: row?.isActive ?? true,
    isListed: false,
    refreshIdleTtl: row?.refreshIdleTtl ?? null,
    refreshMaxAge: row?.refreshMaxAge ?? null,
    source: 'cimd',
    metadataHash: null,
    metadataUrl: metadata.clientId,
    metadataFetchedAt: row?.metadataFetchedAt ?? null,
    lastUsedAt: row?.lastUsedAt ?? null,
    createdAt: row?.createdAt ?? now,
    updatedAt: row?.updatedAt ?? now,
  }
}

/**
 * Writes (or refreshes) the row of a CIMD client when a user consents: the authorization code needs it, and staff see
 * it in the admin UI. Its name, logo, link and redirect URIs follow the document; whether it is active stays staff's.
 */
export async function upsertOAuthCimdApplication(metadata: OAuthClientMetadata): Promise<void> {
  const table = schema.oauthApplications
  const values = {
    name: metadata.name,
    icon: metadata.logoUri,
    loginUrl: metadata.clientUri,
    redirectUris: metadata.redirectUris,
    metadataUrl: metadata.clientId,
    metadataFetchedAt: new Date(),
  }
  await db.insert(table).values({
    id: metadata.clientId,
    clientType: 'public',
    // A public client has no secret to hash; see `secretHash` in the schema.
    secretHash: await sha256Hex(generateSecret()),
    websiteUrl: '',
    allowedRoles: [],
    tags: [],
    wildcardScopes: false,
    ownerId: null,
    isActive: true,
    isListed: false,
    source: 'cimd',
    ...values,
  }).onConflictDoUpdate({ target: table.id, set: values })
}
