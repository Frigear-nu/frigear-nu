// Pure helpers for clients that register themselves (Client ID Metadata Documents, RFC 7591 registration) and for RFC 8707
// resources. Framework free: the server utils, the module and the unit tests share them.
import type { OAuthClientMetadata, OAuthDynamicClientsOptions, OAuthDynamicClientsRuntimeConfig, OAuthRateLimitOptions } from '../../types'

/**
 * The default `dynamicClients.allowedHosts`: the MCP clients people use (Claude, ChatGPT, VS Code), apps on this computer
 * (loopback redirects on any port, e.g. Claude Code and VS Code) and Cursor's `cursor://` redirect.
 */
export const DEFAULT_DYNAMIC_CLIENT_HOSTS = ['claude.ai', 'chatgpt.com', 'vscode.dev', 'localhost', '127.0.0.1', '[::1]', 'cursor://'] as const

/** Loopback host names: an http redirect to one of them only reaches an app on the user's own computer. */
export const LOOPBACK_HOSTNAMES = ['localhost', '127.0.0.1', '[::1]'] as const

/** At most this many redirect URIs per registered client. */
export const MAX_DYNAMIC_REDIRECT_URIS = 10

/** A Client ID Metadata Document may be at most this large. */
export const CLIENT_METADATA_MAX_BYTES = 10 * 1024
/** A metadata document fetch gives up after this long. */
export const CLIENT_METADATA_TIMEOUT_MS = 5000
/** How long a fetched document is kept, at least and at most (its `Cache-Control: max-age` within these). */
export const CLIENT_METADATA_MIN_TTL = 5 * 60
export const CLIENT_METADATA_MAX_TTL = 24 * 60 * 60

const isLoopbackHost = (hostname: string) => (LOOPBACK_HOSTNAMES as readonly string[]).includes(hostname)

/** `http://localhost…`, `http://127.0.0.1…` or `http://[::1]…`, on any port. */
export function isLoopbackRedirectUri(uri: string): boolean {
  if (!URL.canParse(uri)) return false
  const url = new URL(uri)
  return url.protocol === 'http:' && isLoopbackHost(url.hostname)
}

/** Whether `hostname` is the allowlist entry `entry`: the same host, or a subdomain of `*.example.com` (not the apex). */
export function matchesHostEntry(hostname: string, entry: string): boolean {
  const host = hostname.toLowerCase()
  const rule = entry.trim().toLowerCase()
  if (!rule || rule === '*' || rule.endsWith('://')) return false
  if (rule.startsWith('*.')) return host.endsWith(rule.slice(1)) && host.length > rule.length - 1
  return host === rule
}

/** An IP literal or a name that only resolves inside a network: never fetched, even with `'*'`. */
function isPrivateHostname(hostname: string): boolean {
  const host = hostname.toLowerCase()
  if (host.startsWith('[') || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || /^\d+$/.test(host)) return true
  return host === 'localhost' || /\.(?:localhost|local|internal|lan|home|corp|intranet)$/.test(host) || !host.includes('.')
}

/**
 * Whether a redirect URI may be registered under the allowlist (DCR): an https host on it (`'*'` = any), http on a loopback
 * host that is on it (any port), or a custom scheme on it (`cursor://`).
 */
export function isAllowedRedirectHost(uri: string, allowedHosts: readonly string[]): boolean {
  if (!URL.canParse(uri)) return false
  const url = new URL(uri)
  if (url.protocol === 'https:') return allowedHosts.includes('*') || allowedHosts.some(entry => matchesHostEntry(url.hostname, entry))
  if (url.protocol === 'http:') return isLoopbackHost(url.hostname) && allowedHosts.some(entry => entry.trim().toLowerCase() === url.hostname)
  return allowedHosts.some(entry => entry.trim().toLowerCase() === `${url.protocol}//`)
}

/**
 * A `client_id` that names a Client ID Metadata Document: an https URL with a path, no fragment, no credentials, written
 * the way the URL parser writes it (no `..`, no upper-case host). Whether its host is allowed is `isAllowedMetadataUrl`.
 */
export function isClientMetadataUrl(clientId: string): boolean {
  if (clientId.length > 2048 || !clientId.startsWith('https://') || !URL.canParse(clientId)) return false
  const url = new URL(clientId)
  return url.href === clientId && url.pathname !== '/' && !url.hash && !url.username && !url.password
}

/** Whether a metadata document may be fetched from this URL: an https host on the allowlist (`'*'`: any public host). */
export function isAllowedMetadataUrl(clientId: string, allowedHosts: readonly string[]): boolean {
  if (!isClientMetadataUrl(clientId)) return false
  const url = new URL(clientId)
  if (allowedHosts.some(entry => matchesHostEntry(url.hostname, entry) && !isLoopbackHost(entry.trim().toLowerCase()))) return true
  return allowedHosts.includes('*') && !isPrivateHostname(url.hostname)
}

/** A redirect URI a dynamic client may use at all: https, http on loopback or a custom scheme; no fragment, credentials or `*`. */
export function isDynamicRedirectUri(uri: string): boolean {
  if (typeof uri !== 'string' || uri.length > 2048 || uri.includes('*') || !URL.canParse(uri)) return false
  const url = new URL(uri)
  if (url.hash || url.username || url.password) return false
  if (url.protocol === 'https:') return true
  if (url.protocol === 'http:') return isLoopbackHost(url.hostname)
  return /^[a-z][a-z0-9+.-]*:$/.test(url.protocol) && !['javascript:', 'data:', 'file:', 'blob:', 'vbscript:', 'about:', 'ws:', 'wss:', 'ftp:'].includes(url.protocol)
}

/** The registration of a DCR client after normalisation: what is stored and what the hash covers. */
export type NormalizedDcrMetadata = {
  /** Sorted, unique, exact strings. */
  redirectUris: string[]
  /** Trimmed; `''` when the client sent none. */
  clientName: string
  clientUri: string | null
  logoUri: string | null
}

export type DcrMetadataError = { ok: false, error: 'invalid_redirect_uri' | 'invalid_client_metadata', description: string }
export type DcrMetadataResult = { ok: true, metadata: NormalizedDcrMetadata } | DcrMetadataError

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

/** An https URL for display (`client_uri`, `logo_uri`); anything else is dropped. */
function optionalHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048 || !URL.canParse(value)) return null
  const url = new URL(value)
  return url.protocol === 'https:' && !url.username && !url.password ? url.href : null
}

/**
 * Validates and normalises an RFC 7591 registration request. The client only chooses its redirect URIs (at most 10,
 * https, loopback or a custom scheme, each allowed by `allowedHosts`), its name and its links; the grant types, response
 * types and authentication method are the server's (public, PKCE). A logo is only kept from an allowed https host.
 */
export function normalizeDcrMetadata(body: unknown, allowedHosts: readonly string[]): DcrMetadataResult {
  if (!isRecord(body)) return { ok: false, error: 'invalid_client_metadata', description: 'The registration must be a JSON object.' }
  const uris = body.redirect_uris
  if (!Array.isArray(uris) || !uris.length) return { ok: false, error: 'invalid_redirect_uri', description: 'redirect_uris must list at least one redirect URI.' }
  if (uris.some(uri => typeof uri !== 'string')) return { ok: false, error: 'invalid_redirect_uri', description: 'redirect_uris must be strings.' }
  const redirectUris = [...new Set(uris as string[])].sort()
  if (redirectUris.length > MAX_DYNAMIC_REDIRECT_URIS) {
    return { ok: false, error: 'invalid_redirect_uri', description: `At most ${MAX_DYNAMIC_REDIRECT_URIS} redirect URIs are allowed.` }
  }
  const invalid = redirectUris.find(uri => !isDynamicRedirectUri(uri))
  if (invalid) return { ok: false, error: 'invalid_redirect_uri', description: `"${invalid.slice(0, 200)}" is not a valid redirect URI (https, http on localhost, or an app's own scheme).` }
  const refused = redirectUris.find(uri => !isAllowedRedirectHost(uri, allowedHosts))
  if (refused) return { ok: false, error: 'invalid_redirect_uri', description: `"${refused.slice(0, 200)}" is not on this server's list of allowed clients.` }

  if (body.client_name !== undefined && typeof body.client_name !== 'string') {
    return { ok: false, error: 'invalid_client_metadata', description: 'client_name must be a string.' }
  }
  const clientName = (body.client_name ?? '').trim()
  if (clientName.length > 120) return { ok: false, error: 'invalid_client_metadata', description: 'client_name may be at most 120 characters.' }
  const logoUri = optionalHttpsUrl(body.logo_uri)
  return {
    ok: true,
    metadata: {
      redirectUris,
      clientName,
      clientUri: optionalHttpsUrl(body.client_uri),
      logoUri: logoUri && isAllowedRedirectHost(logoUri, allowedHosts) ? logoUri : null,
    },
  }
}

/**
 * What identifies a DCR client for deduplication: the sorted redirect URIs, the trimmed name and the (fixed) authentication
 * method, as canonical JSON. Its SHA-256 is the `metadataHash`, so registering the same metadata again returns the client.
 */
export function dcrMetadataFingerprint(metadata: Pick<NormalizedDcrMetadata, 'redirectUris' | 'clientName'>): string {
  return JSON.stringify({
    client_name: metadata.clientName.trim(),
    redirect_uris: [...new Set(metadata.redirectUris)].sort(),
    token_endpoint_auth_method: 'none',
  })
}

/** The name shown for a client that gave none: the host of its first redirect URI (`claude.ai`, `localhost`). */
export function fallbackClientName(redirectUris: readonly string[]): string {
  const first = redirectUris[0]
  if (!first || !URL.canParse(first)) return 'Unnamed application'
  const url = new URL(first)
  return url.hostname || url.protocol.replace(/:$/, '')
}

/**
 * Validates a fetched Client ID Metadata Document for `url`: a JSON object whose `client_id` is the URL itself and whose
 * `redirect_uris` lists 1 to 10 valid redirect URIs. Its `token_endpoint_auth_method` is ignored: the client is public
 * whatever it says (ChatGPT lists `private_key_jwt` and accepts `none`). Throws an `Error` saying what is wrong.
 */
export function validateClientMetadataDocument(document: unknown, url: string): OAuthClientMetadata {
  if (!isRecord(document)) throw new Error('The client metadata document is not a JSON object.')
  if (document.client_id !== url) throw new Error('The client metadata document names another client_id.')
  const uris = document.redirect_uris
  if (!Array.isArray(uris) || !uris.length || uris.some(uri => typeof uri !== 'string')) throw new Error('The client metadata document lists no redirect_uris.')
  const redirectUris = [...new Set(uris as string[])]
  if (redirectUris.length > MAX_DYNAMIC_REDIRECT_URIS) throw new Error(`The client metadata document lists more than ${MAX_DYNAMIC_REDIRECT_URIS} redirect_uris.`)
  const invalid = redirectUris.find(uri => !isDynamicRedirectUri(uri))
  if (invalid) throw new Error(`The client metadata document lists an invalid redirect URI: "${invalid.slice(0, 200)}".`)
  const rawName = typeof document.client_name === 'string' ? document.client_name.trim().slice(0, 120) : ''
  return {
    clientId: url,
    name: rawName || new URL(url).hostname,
    redirectUris,
    clientUri: optionalHttpsUrl(document.client_uri),
    logoUri: optionalHttpsUrl(document.logo_uri),
  }
}

/**
 * How long to keep a fetched document, in seconds: its `Cache-Control` `max-age` (`no-store`/`no-cache` and none count as
 * the minimum), kept between 5 minutes and 24 hours.
 */
export function clientMetadataTtl(cacheControl: string | null | undefined): number {
  const header = (cacheControl ?? '').toLowerCase()
  const match = /(?:^|[,\s])max-age\s*=\s*"?(\d+)"?/.exec(header)
  const seconds = /no-store|no-cache/.test(header) || !match ? CLIENT_METADATA_MIN_TTL : Number(match[1])
  return Math.min(CLIENT_METADATA_MAX_TTL, Math.max(CLIENT_METADATA_MIN_TTL, seconds))
}

export type FetchClientMetadataOptions = {
  /** The fetch to use (tests inject one). Defaults to the global `fetch`. */
  fetch?: typeof fetch
  timeoutMs?: number
  maxBytes?: number
}

/**
 * Fetches a Client ID Metadata Document: no redirects followed, a 5 second timeout, 10 KB at most, JSON only. Returns the
 * parsed body and how long it may be kept (`clientMetadataTtl`). Throws an `Error` saying what went wrong.
 */
export async function fetchClientMetadataDocument(url: string, options: FetchClientMetadataOptions = {}): Promise<{ document: unknown, ttl: number }> {
  const maxBytes = options.maxBytes ?? CLIENT_METADATA_MAX_BYTES
  const doFetch = options.fetch ?? globalThis.fetch
  let response: Response
  try {
    response = await doFetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(options.timeoutMs ?? CLIENT_METADATA_TIMEOUT_MS),
      headers: { accept: 'application/json' },
    })
  }
  catch (error) {
    throw new Error(`The client metadata document could not be fetched (${(error as Error).name === 'TimeoutError' ? 'timed out' : 'network error'}).`, { cause: error })
  }
  if (response.status !== 200) {
    await response.body?.cancel().catch(() => {})
    throw new Error((response.status >= 300 && response.status < 400) || response.type === 'opaqueredirect'
      ? 'The client metadata document redirects; redirects are not followed.'
      : `The client metadata document answered ${response.status}.`)
  }
  if (!/^application\/(?:[\w.+-]+\+)?json\s*(?:;|$)/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel().catch(() => {})
    throw new Error('The client metadata document is not JSON.')
  }
  const length = Number(response.headers.get('content-length') ?? 0)
  if (length > maxBytes) {
    await response.body?.cancel().catch(() => {})
    throw new Error('The client metadata document is too large.')
  }
  const text = await readLimited(response, maxBytes)
  let document: unknown
  try {
    document = JSON.parse(text)
  }
  catch {
    throw new Error('The client metadata document is not valid JSON.')
  }
  return { document, ttl: clientMetadataTtl(response.headers.get('cache-control')) }
}

/** The body as text, refusing (and cancelling) it past `maxBytes`. */
async function readLimited(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return ''
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel().catch(() => {})
      throw new Error('The client metadata document is too large.')
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(bytes)
}

/**
 * An RFC 8707 resource in its canonical form: an absolute URL without fragment or credentials, without a trailing `/`
 * (`https://example.com/mcp/` and `https://example.com/mcp` are one resource). A site path (`/mcp`) is resolved against
 * `base` (the issuer). `null` when it is not a resource.
 */
export function normalizeResource(value: string, base?: string): string | null {
  const input = value.trim()
  if (!input || input.length > 2048) return null
  let url: URL
  try {
    if (input.startsWith('/') && !input.startsWith('//')) {
      if (!base) return null
      url = new URL(`${base.replace(/\/+$/, '')}${input}`)
    }
    else url = new URL(input)
  }
  catch {
    return null
  }
  if (url.hash || url.username || url.password || !['https:', 'http:'].includes(url.protocol)) return null
  if (input.includes('#')) return null
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}${url.search}`
}

/** Whether a request path is the resource's path or below it (`/mcp`, `/mcp/x`; not `/mcpx`). */
export function isUnderResourcePath(pathname: string, resource: string): boolean {
  if (!URL.canParse(resource)) return false
  const base = new URL(resource).pathname.replace(/\/+$/, '')
  if (!base) return true
  const path = pathname.split('?')[0]!
  return path === base || path.startsWith(`${base}/`)
}

const HOUR = 60 * 60

const positiveInt = (value: unknown, what: string, fallback: number, { allowZero = false } = {}): number => {
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || (!allowZero && value === 0)) {
    throw new Error(`${what} must be a ${allowZero ? 'non-negative' : 'positive'} whole number, got "${String(value)}".`)
  }
  return value
}

/**
 * `oauthServer.dynamicClients` with its defaults: CIMD and DCR on, `DEFAULT_DYNAMIC_CLIENT_HOSTS`, 10 registrations an
 * hour per IP, 500 new clients a day, unused clients deleted after 24 hours and idle ones after 90 days. `false` turns
 * both kinds off. Throws on an invalid value.
 */
export function resolveDynamicClientsOptions(options: OAuthDynamicClientsOptions | false | undefined): OAuthDynamicClientsRuntimeConfig {
  const value = options === false ? { dcr: false, cimd: false } : options ?? {}
  const allowedHosts = (value.allowedHosts ?? [...DEFAULT_DYNAMIC_CLIENT_HOSTS]).map(host => host.trim()).filter(Boolean)
  const bad = allowedHosts.find(host => host !== '*' && !/^(?:\*\.)?[a-z0-9.-]+$/i.test(host) && !/^\[[0-9a-f:.]+\]$/i.test(host) && !/^[a-z][a-z0-9+.-]*:\/\/$/i.test(host))
  if (bad) throw new Error(`dynamicClients.allowedHosts entries are hosts ("claude.ai", "*.example.com", "localhost"), schemes ("cursor://") or "*", got "${bad}".`)
  return {
    dcr: value.dcr !== false,
    cimd: value.cimd !== false,
    allowedHosts,
    defaultResource: value.defaultResource?.trim() ?? '',
    registerRateLimit: {
      max: positiveInt(value.registerRateLimit?.max, 'dynamicClients.registerRateLimit.max', 10, { allowZero: true }),
      windowSeconds: positiveInt(value.registerRateLimit?.windowSeconds, 'dynamicClients.registerRateLimit.windowSeconds', HOUR),
    },
    dailyCeiling: positiveInt(value.dailyCeiling, 'dynamicClients.dailyCeiling', 500, { allowZero: true }),
    unusedTtl: positiveInt(value.unusedTtl, 'dynamicClients.unusedTtl', 24 * HOUR),
    idleTtl: positiveInt(value.idleTtl, 'dynamicClients.idleTtl', 90 * 24 * HOUR),
  }
}

/** `oauthServer.rateLimit` with its defaults (per IP and minute: 60 authorization requests, 120 token requests, 20 document fetches). */
export function resolveOAuthRateLimit(options: OAuthRateLimitOptions | false | undefined): Required<OAuthRateLimitOptions> {
  if (options === false) return { windowSeconds: 60, authorize: 0, token: 0, metadataFetch: 0 }
  return {
    windowSeconds: positiveInt(options?.windowSeconds, 'rateLimit.windowSeconds', 60),
    authorize: positiveInt(options?.authorize, 'rateLimit.authorize', 60, { allowZero: true }),
    token: positiveInt(options?.token, 'rateLimit.token', 120, { allowZero: true }),
    metadataFetch: positiveInt(options?.metadataFetch, 'rateLimit.metadataFetch', 20, { allowZero: true }),
  }
}
