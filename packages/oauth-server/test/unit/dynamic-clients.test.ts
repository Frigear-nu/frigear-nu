import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_DYNAMIC_CLIENT_HOSTS,
  clientMetadataTtl,
  dcrMetadataFingerprint,
  fetchClientMetadataDocument,
  isAllowedMetadataUrl,
  isAllowedRedirectHost,
  isClientMetadataUrl,
  isUnderResourcePath,
  matchesLoopbackRedirect,
  normalizeDcrMetadata,
  normalizeResource,
  resolveDynamicClientsOptions,
  resolveOAuthRateLimit,
  validateClientMetadataDocument,
  validateRedirectUri,
} from '../../src/runtime/utils'

const hosts = [...DEFAULT_DYNAMIC_CLIENT_HOSTS]

describe('allowlist', () => {
  it('allows the default MCP clients, loopback on any port and the cursor scheme as redirects', () => {
    expect(isAllowedRedirectHost('https://claude.ai/api/mcp/auth_callback', hosts)).toBe(true)
    expect(isAllowedRedirectHost('https://chatgpt.com/connector_platform_oauth_redirect', hosts)).toBe(true)
    expect(isAllowedRedirectHost('https://vscode.dev/redirect', hosts)).toBe(true)
    expect(isAllowedRedirectHost('http://127.0.0.1:33418/', hosts)).toBe(true)
    expect(isAllowedRedirectHost('http://localhost:5173/callback', hosts)).toBe(true)
    expect(isAllowedRedirectHost('http://[::1]:8080/cb', hosts)).toBe(true)
    expect(isAllowedRedirectHost('cursor://anysphere.cursor-mcp/oauth/callback', hosts)).toBe(true)
  })

  it('refuses other hosts, http off loopback, other schemes and look-alikes', () => {
    expect(isAllowedRedirectHost('https://evil.example.com/cb', hosts)).toBe(false)
    expect(isAllowedRedirectHost('https://claude.ai.evil.com/cb', hosts)).toBe(false)
    expect(isAllowedRedirectHost('https://evilclaude.ai/cb', hosts)).toBe(false)
    expect(isAllowedRedirectHost('http://claude.ai/cb', hosts)).toBe(false)
    expect(isAllowedRedirectHost('vscode://callback', hosts)).toBe(false)
    expect(isAllowedRedirectHost('not a url', hosts)).toBe(false)
  })

  it('matches subdomain wildcards (not the apex) and opens https to any host with "*"', () => {
    expect(isAllowedRedirectHost('https://app.example.com/cb', ['*.example.com'])).toBe(true)
    expect(isAllowedRedirectHost('https://example.com/cb', ['*.example.com'])).toBe(false)
    expect(isAllowedRedirectHost('https://anything.test/cb', ['*'])).toBe(true)
    // `*` does not open http or schemes.
    expect(isAllowedRedirectHost('http://localhost/cb', ['*'])).toBe(false)
    expect(isAllowedRedirectHost('cursor://x/cb', ['*'])).toBe(false)
  })

  it('reads metadata documents only from https hosts on the list, never loopback or private hosts', () => {
    expect(isAllowedMetadataUrl('https://claude.ai/oauth/claude-code-client-metadata', hosts)).toBe(true)
    expect(isAllowedMetadataUrl('https://chatgpt.com/oauth/client.json', hosts)).toBe(true)
    expect(isAllowedMetadataUrl('https://evil.example.com/client.json', hosts)).toBe(false)
    expect(isAllowedMetadataUrl('https://localhost/client.json', hosts)).toBe(false)
    expect(isAllowedMetadataUrl('http://claude.ai/client.json', hosts)).toBe(false)
    expect(isAllowedMetadataUrl('https://public.example.org/client.json', ['*'])).toBe(true)
    expect(isAllowedMetadataUrl('https://10.0.0.1/client.json', ['*'])).toBe(false)
    expect(isAllowedMetadataUrl('https://db.internal/client.json', ['*'])).toBe(false)
  })

  it('takes only canonical https URLs with a path as metadata document client ids', () => {
    expect(isClientMetadataUrl('https://claude.ai/oauth/claude-code-client-metadata')).toBe(true)
    expect(isClientMetadataUrl('https://claude.ai/')).toBe(false)
    expect(isClientMetadataUrl('https://claude.ai/a/../b')).toBe(false)
    expect(isClientMetadataUrl('https://user:pw@claude.ai/x')).toBe(false)
    expect(isClientMetadataUrl('https://claude.ai/x#frag')).toBe(false)
    expect(isClientMetadataUrl('app_123')).toBe(false)
  })
})

describe('DCR metadata', () => {
  it('normalises: sorted unique redirect URIs, trimmed name, links kept, logo only from an allowed host', () => {
    const result = normalizeDcrMetadata({
      client_name: '  Claude  ',
      redirect_uris: ['https://claude.ai/b', 'https://claude.ai/a', 'https://claude.ai/b'],
      client_uri: 'https://claude.ai/',
      logo_uri: 'https://tracker.example.com/pixel.png',
      token_endpoint_auth_method: 'client_secret_basic',
      grant_types: ['client_credentials'],
    }, hosts)
    expect(result).toEqual({
      ok: true,
      metadata: { redirectUris: ['https://claude.ai/a', 'https://claude.ai/b'], clientName: 'Claude', clientUri: 'https://claude.ai/', logoUri: null },
    })
    const withLogo = normalizeDcrMetadata({ redirect_uris: ['https://claude.ai/a'], logo_uri: 'https://claude.ai/logo.png' }, hosts)
    expect(withLogo.ok && withLogo.metadata.logoUri).toBe('https://claude.ai/logo.png')
  })

  it('refuses missing, invalid, too many or disallowed redirect URIs and a bad name', () => {
    expect(normalizeDcrMetadata({}, hosts)).toMatchObject({ ok: false, error: 'invalid_redirect_uri' })
    expect(normalizeDcrMetadata({ redirect_uris: ['https://claude.ai/cb#x'] }, hosts)).toMatchObject({ ok: false, error: 'invalid_redirect_uri' })
    expect(normalizeDcrMetadata({ redirect_uris: ['javascript:alert(1)'] }, hosts)).toMatchObject({ ok: false, error: 'invalid_redirect_uri' })
    expect(normalizeDcrMetadata({ redirect_uris: ['https://evil.example.com/cb'] }, hosts)).toMatchObject({ ok: false, error: 'invalid_redirect_uri' })
    const eleven = Array.from({ length: 11 }, (_, index) => `http://localhost/cb${index}`)
    expect(normalizeDcrMetadata({ redirect_uris: eleven }, hosts)).toMatchObject({ ok: false, error: 'invalid_redirect_uri' })
    expect(normalizeDcrMetadata({ redirect_uris: ['http://localhost/cb'], client_name: 42 }, hosts)).toMatchObject({ ok: false, error: 'invalid_client_metadata' })
    expect(normalizeDcrMetadata([], hosts)).toMatchObject({ ok: false, error: 'invalid_client_metadata' })
  })

  it('fingerprints the same metadata the same way, whatever the order or padding', () => {
    const a = dcrMetadataFingerprint({ redirectUris: ['https://claude.ai/b', 'https://claude.ai/a'], clientName: 'Claude ' })
    const b = dcrMetadataFingerprint({ redirectUris: ['https://claude.ai/a', 'https://claude.ai/b', 'https://claude.ai/a'], clientName: 'Claude' })
    expect(a).toBe(b)
    expect(dcrMetadataFingerprint({ redirectUris: ['https://claude.ai/a'], clientName: 'Claude' })).not.toBe(a)
    expect(JSON.parse(a)).toMatchObject({ token_endpoint_auth_method: 'none' })
  })
})

describe('loopback redirects of dynamic clients', () => {
  it('matches http://localhost on any port only when allowed', () => {
    expect(matchesLoopbackRedirect('http://localhost:4567/callback', 'http://localhost/callback')).toBe(false)
    expect(matchesLoopbackRedirect('http://localhost:4567/callback', 'http://localhost/callback', { allowLocalhost: true })).toBe(true)
    expect(matchesLoopbackRedirect('http://localhost:4567/other', 'http://localhost/callback', { allowLocalhost: true })).toBe(false)
    expect(matchesLoopbackRedirect('http://127.0.0.1:4567/callback', 'http://localhost/callback', { allowLocalhost: true })).toBe(false)
  })

  it('keeps first-party clients to the IP literals', () => {
    const rules = { websiteUrl: null, redirectUris: ['http://localhost/callback'], allowNativeRedirects: true, clientType: 'public' as const }
    expect(validateRedirectUri('http://localhost:4567/callback', rules)).toBe(false)
    expect(validateRedirectUri('http://localhost:4567/callback', { ...rules, allowLocalhost: true })).toBe(true)
    expect(validateRedirectUri('http://localhost/callback', rules)).toBe(true)
  })
})

describe('Client ID Metadata Documents', () => {
  const url = 'https://claude.ai/oauth/claude-code-client-metadata'

  it('accepts a document naming itself, public whatever auth method it lists', () => {
    expect(validateClientMetadataDocument({
      client_id: url,
      client_name: 'Claude Code',
      redirect_uris: ['http://localhost/callback', 'http://127.0.0.1/callback'],
      token_endpoint_auth_method: 'private_key_jwt',
      logo_uri: 'http://insecure.example.com/logo.png',
    }, url)).toEqual({ clientId: url, name: 'Claude Code', redirectUris: ['http://localhost/callback', 'http://127.0.0.1/callback'], clientUri: null, logoUri: null })
  })

  it('refuses another client_id, no or invalid redirect URIs', () => {
    expect(() => validateClientMetadataDocument({ client_id: 'https://claude.ai/other', redirect_uris: ['http://localhost/cb'] }, url)).toThrow(/another client_id/)
    expect(() => validateClientMetadataDocument({ client_id: url }, url)).toThrow(/no redirect_uris/)
    expect(() => validateClientMetadataDocument({ client_id: url, redirect_uris: ['http://evil.example.com/cb'] }, url)).toThrow(/invalid redirect URI/)
    expect(() => validateClientMetadataDocument('nope', url)).toThrow(/not a JSON object/)
  })

  it('keeps a document between 5 minutes and a day, by its Cache-Control', () => {
    expect(clientMetadataTtl('max-age=3600')).toBe(3600)
    expect(clientMetadataTtl('public, max-age=10')).toBe(300)
    expect(clientMetadataTtl('max-age=999999')).toBe(86400)
    expect(clientMetadataTtl('no-store')).toBe(300)
    expect(clientMetadataTtl(null)).toBe(300)
  })

  const respond = (body: BodyInit | null, init: ResponseInit) => vi.fn(async () => new Response(body, init)) as unknown as typeof fetch

  it('fetches without following redirects, JSON only, at most 10 KB', async () => {
    const ok = respond(JSON.stringify({ client_id: url }), { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'max-age=7200' } })
    await expect(fetchClientMetadataDocument(url, { fetch: ok })).resolves.toEqual({ document: { client_id: url }, ttl: 7200 })
    expect((ok as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![1]).toMatchObject({ redirect: 'manual' })

    await expect(fetchClientMetadataDocument(url, { fetch: respond(null, { status: 302, headers: { location: 'https://evil.example.com' } }) })).rejects.toThrow(/redirects/)
    await expect(fetchClientMetadataDocument(url, { fetch: respond('<html>', { status: 200, headers: { 'content-type': 'text/html' } }) })).rejects.toThrow(/not JSON/)
    await expect(fetchClientMetadataDocument(url, { fetch: respond('x'.repeat(11 * 1024), { status: 200, headers: { 'content-type': 'application/json' } }) })).rejects.toThrow(/too large/)
    await expect(fetchClientMetadataDocument(url, { fetch: respond('{', { status: 200, headers: { 'content-type': 'application/json' } }) })).rejects.toThrow(/not valid JSON/)
    await expect(fetchClientMetadataDocument(url, { fetch: respond('', { status: 404 }) })).rejects.toThrow(/404/)
  })
})

describe('resources (RFC 8707)', () => {
  it('canonicalises resources and resolves site paths against the issuer', () => {
    expect(normalizeResource('/mcp', 'https://id.example.com')).toBe('https://id.example.com/mcp')
    expect(normalizeResource('https://id.example.com/mcp/')).toBe('https://id.example.com/mcp')
    expect(normalizeResource('https://ID.example.com/mcp')).toBe('https://id.example.com/mcp')
    expect(normalizeResource('https://id.example.com')).toBe('https://id.example.com')
    expect(normalizeResource('/mcp')).toBeNull()
    expect(normalizeResource('https://id.example.com/mcp#x')).toBeNull()
    expect(normalizeResource('urn:example:resource')).toBeNull()
    expect(normalizeResource('not a url')).toBeNull()
  })

  it('accepts requests under the resource path only', () => {
    expect(isUnderResourcePath('/mcp', 'https://id.example.com/mcp')).toBe(true)
    expect(isUnderResourcePath('/mcp/tools', 'https://id.example.com/mcp')).toBe(true)
    expect(isUnderResourcePath('/mcpx', 'https://id.example.com/mcp')).toBe(false)
    expect(isUnderResourcePath('/api/test/whoami', 'https://id.example.com/mcp')).toBe(false)
  })
})

describe('options', () => {
  it('fills in the dynamic client defaults and turns both kinds off with false', () => {
    expect(resolveDynamicClientsOptions(undefined)).toEqual({
      dcr: true,
      cimd: true,
      allowedHosts: hosts,
      defaultResource: '',
      registerRateLimit: { max: 10, windowSeconds: 3600 },
      dailyCeiling: 500,
      unusedTtl: 86400,
      idleTtl: 90 * 86400,
    })
    expect(resolveDynamicClientsOptions(false)).toMatchObject({ dcr: false, cimd: false })
    expect(() => resolveDynamicClientsOptions({ allowedHosts: ['https://claude.ai'] })).toThrow(/allowedHosts/)
    expect(() => resolveDynamicClientsOptions({ dailyCeiling: -1 })).toThrow(/dailyCeiling/)
  })

  it('fills in the rate limits and turns them off with false', () => {
    expect(resolveOAuthRateLimit(undefined)).toEqual({ windowSeconds: 60, authorize: 60, token: 120, metadataFetch: 20 })
    expect(resolveOAuthRateLimit(false)).toEqual({ windowSeconds: 60, authorize: 0, token: 0, metadataFetch: 0 })
  })
})
