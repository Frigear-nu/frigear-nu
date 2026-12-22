import { fileURLToPath } from 'node:url'
import { generateKeyPairSync } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { afterAll, describe, expect, it } from 'vitest'
import { $fetch, fetch, setup } from '@nuxt/test-utils/e2e'
import { SignJWT, createLocalJWKSet, decodeProtectedHeader, decodeJwt, importPKCS8, jwtVerify } from 'jose'
import { apiClient, expectApiError } from '@frigear-nu/module-kit/testing'
import { usersApi } from '@frigear-nu/users/api'
import { authApi } from '@frigear-nu/auth/api'
import { oauthServerApi, oidc } from '../src/runtime/utils/api'
import { CALLBACK, authorizeQuery, basic, form, json, ok, pkce, registerUser } from './helpers'
import type { Json, Session } from './helpers'

// The key pair only exists for this run. A single-line PEM with literal `\n` is what env files hold.
const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
})
process.env.NUXT_OAUTH_SERVER_PRIVATE_KEY = privateKey.replaceAll('\n', '\\n')

// A key that was rotated out: only its public half is configured, as `{ kid: pem }` JSON.
const retired = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
})
process.env.NUXT_OAUTH_SERVER_PREVIOUS_PUBLIC_KEYS = JSON.stringify({ 'key-0': retired.publicKey })

// The rate limits are off under `nuxt dev`; on here (in the fixture's KV), with room for everything but the client
// registration limit the dynamic client tests reach. The fixture sets the OAuth endpoints' limits out of reach too.
process.env.NUXT_AUTHENTICATION_RATE_LIMIT_ENABLED = 'true'
process.env.NUXT_AUTHENTICATION_RATE_LIMIT_REQUESTS = '100000'
process.env.NUXT_AUTHENTICATION_RATE_LIMIT_LOGIN = '100000'
process.env.NUXT_AUTHENTICATION_RATE_LIMIT_LOGIN_IP = '100000'

let counter = 0

async function mcpRpc(cookie: string | undefined, method: string, params: Json = {}, headers: Record<string, string> = {}) {
  const response = await fetch('/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'accept': 'application/json, text/event-stream', ...(cookie ? { cookie } : {}), ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  const text = await response.text()
  const payload = text.trimStart().startsWith('{') ? text : text.split('\n').find(line => line.startsWith('data:'))?.slice(5) ?? '{}'
  return JSON.parse(payload) as { result?: Json, error?: Json }
}

describe('oauth-server (authenticated, database-backed)', async () => {
  const rootDir = fileURLToPath(new URL('./fixtures/authenticated', import.meta.url))
  const dataDir = fileURLToPath(new URL('./fixtures/authenticated/.data', import.meta.url))
  await rm(dataDir, { recursive: true, force: true })
  afterAll(() => rm(dataDir, { recursive: true, force: true }))

  await setup({ rootDir, dev: true, serverStartTimeout: 180_000, setupTimeout: 240_000 })

  const user = (name: string, domain = 'member.test') => registerUser(name, `${name.toLowerCase()}${++counter}@${domain}`)
  let staff: Session

  async function createApp(overrides: Json = {}) {
    staff ??= await user('Staff', 'staff.test')
    return ok(await json(staff.cookie, 'POST', oauthServerApi.admin.applications, {
      name: `App ${++counter}`,
      websiteUrl: 'https://app.example.com',
      allowedRoles: ['staff'],
      ...overrides,
    }))
  }

  /** Runs the whole flow up to the redirect with a code; returns the code (or the failing response). */
  async function authorizeCode(session: Session, clientId: string, challenge: string, extra: Record<string, string> = {}) {
    const query = authorizeQuery(clientId, challenge, extra)
    const entry = await fetch(`${oidc.authorize}?${query}`, { headers: { cookie: session.cookie }, redirect: 'manual' })
    expect(entry.status, await entry.clone().text()).toBe(302)
    expect(entry.headers.get('location')).toBe(`/authorize?${query}`)
    const decision = await ok(await json(session.cookie, 'POST', oidc.authorize, { ...Object.fromEntries(query), approved: true }))
    const url = new URL(decision.redirectUrl)
    expect(`${url.origin}${url.pathname}`).toBe(CALLBACK)
    expect(url.searchParams.get('state')).toBe('state-123')
    return url.searchParams.get('code')!
  }

  const tokenRequest = (app: Json, body: Record<string, string>) =>
    form(oidc.token, body, { authorization: basic(app.clientId, app.clientSecret) })

  describe('discovery', () => {
    it('serves the OIDC configuration and a public-only JWKS', async () => {
      const config = await $fetch<Json>(oidc.configuration)
      expect(config.issuer).toBe('https://id.example.test')
      expect(config.token_endpoint).toBe('https://id.example.test/oauth/token')
      // OIDC, the named scopes, then every permission a token may hold, never session-only ones.
      expect(config.scopes_supported.slice(0, 3)).toEqual(['openid', 'profile', 'email'])
      expect(config.scopes_supported).toEqual(expect.arrayContaining(['groups', 'inventory:read', 'inventory:write', 'shop:order', 'vouchers:read', 'oauth:read']))
      expect(config.scopes_supported).not.toContain('inventory:manage')
      expect(config.scopes_supported).not.toContain('oauth:manage')
      expect(config.introspection_endpoint).toBe('https://id.example.test/oauth/introspect')
      expect(config.code_challenge_methods_supported).toEqual(['S256'])
      expect(config.token_endpoint_auth_methods_supported).toEqual(['client_secret_basic', 'client_secret_post', 'none'])
      expect(config.prompt_values_supported).toEqual(['none', 'login', 'consent'])
      expect(config.claims_supported).toContain('auth_time')

      const jwks = await $fetch<Json>(oidc.jwks)
      expect(jwks.keys).toHaveLength(2) // the current key and the retired one, see the rotation tests
      expect(jwks.keys[0]).toMatchObject({ kty: 'RSA', alg: 'RS256', use: 'sig', kid: 'key-1' })
      expect(jwks.keys[0].d).toBeUndefined()
    })

    it('keeps publishing the previous key while rotating', async () => {
      const jwks = await $fetch<Json>(oidc.jwks)
      expect(jwks.keys.map((key: Json) => key.kid)).toEqual(['key-1', 'key-0'])
      for (const key of jwks.keys) expect(key.d).toBeUndefined()
    })
  })

  describe('admin gate and application management', () => {
    it('denies by default: anonymous 401, non-staff 403', async () => {
      expect((await json(undefined, 'GET', oauthServerApi.admin.applications)).status).toBe(401)
      const member = await user('Member')
      expect((await json(member.cookie, 'GET', oauthServerApi.admin.applications)).status).toBe(403)
      expect((await json(member.cookie, 'POST', oauthServerApi.admin.applications, { name: 'x', websiteUrl: 'https://x.test' })).status).toBe(403)
    })

    it('validates input', async () => {
      staff ??= await user('Staff', 'staff.test')
      const post = (body: Json) => json(staff.cookie, 'POST', oauthServerApi.admin.applications, body)
      expect((await post({ name: 'x', websiteUrl: 'http://app.example.com' })).status).toBe(400)
      expect((await post({ name: 'x', websiteUrl: 'https://app.example.com/path' })).status).toBe(400)
      expect((await post({ name: '', websiteUrl: 'https://app.example.com' })).status).toBe(400)
      expect((await post({ name: 'x', websiteUrl: 'https://app.example.com', previewUrlPattern: 'http://*.x.dev' })).status).toBe(400)
      expect((await post({ name: 'x', websiteUrl: 'https://app.example.com', previewUrlPattern: 'https://*.x.dev?.evil.com' })).status).toBe(400)
      expect((await post({ name: 'x', websiteUrl: 'https://app.example.com', previewUrlPattern: 'https://*.dev' })).status).toBe(400)
    })

    it('creates, lists, edits and deletes without leaking secrets', async () => {
      const created = await createApp({ tags: ['b', 'a', 'a'], allowedRoles: ['staff', 'member', 'staff'] })
      expect(created.clientId).toBe(created.id)
      expect(created.clientId).toMatch(/^app_/)
      expect(created.clientSecret).toHaveLength(64)
      expect(created.issuer).toMatch(/^https?:\/\/\S+[^/]$/)
      expect(created.secretHash).toBeUndefined()
      expect(created.allowedRoles).toEqual(['member', 'staff'])
      expect(created.tags).toEqual(['b', 'a'])

      const api = apiClient({ cookie: staff.cookie })
      const list = await api.json<Json>('GET', `${oauthServerApi.admin.applications}?q=${created.id}`)
      expect(list).toMatchObject({ total: 1, page: 1, pageSize: 20 })
      const listed = list.items[0]
      expect(listed.id).toBe(created.id)
      expect(listed.callbackUrl).toBe(CALLBACK)
      expect(listed.activeGrants).toBe(0)
      expect(listed.secretHash).toBeUndefined()
      expect(listed.clientSecret).toBeUndefined()

      const detail = await api.json<Json>('GET', oauthServerApi.admin.application(created.id))
      expect(detail).toMatchObject({ id: created.id, callbackUrl: CALLBACK, activeGrants: 0 })
      expect(detail.createdAt).toBe(new Date(detail.createdAt).toISOString())

      const edited = await api.json<Json>('PATCH', oauthServerApi.admin.application(created.id), { name: 'Renamed', priority: 5 })
      expect(edited).toMatchObject({ name: 'Renamed', priority: 5, websiteUrl: 'https://app.example.com', callbackUrl: CALLBACK })

      const deleted = await api.fetch('DELETE', oauthServerApi.admin.application(created.id))
      expect(deleted.status).toBe(204)
      expect(await deleted.text()).toBe('')
      await expectApiError(api.json('GET', oauthServerApi.admin.application(created.id)), 404, 'not_found')
      await expectApiError(api.json('DELETE', oauthServerApi.admin.application(created.id)), 404, 'not_found')
      await expectApiError(api.json('POST', oauthServerApi.admin.revoke(created.id)), 404, 'not_found')
      await expectApiError(api.json('POST', oauthServerApi.admin.rotateSecret(created.id)), 404, 'not_found')
    })

    it('pages, searches and sorts the list', async () => {
      const tag = `page${++counter}`
      const apps = [] as Json[]
      for (const name of ['Charlie', 'Alpha', 'Bravo']) apps.push(await createApp({ name: `${tag} ${name}` }))
      const api = apiClient({ cookie: staff.cookie })
      const list = (query: Record<string, string>) => api.json<Json>('GET', `${oauthServerApi.admin.applications}?${new URLSearchParams(query)}`)

      const first = await list({ q: tag, pageSize: '2', sort: 'name', order: 'asc' })
      expect(first).toMatchObject({ total: 3, page: 1, pageSize: 2 })
      expect(first.items.map((item: Json) => item.name)).toEqual([`${tag} Alpha`, `${tag} Bravo`])
      const second = await list({ q: tag, pageSize: '2', page: '2', sort: 'name', order: 'asc' })
      expect(second.items.map((item: Json) => item.name)).toEqual([`${tag} Charlie`])

      // The client id is searchable too, and wildcards are literal.
      expect((await list({ q: apps[1]!.id })).items.map((item: Json) => item.id)).toEqual([apps[1]!.id])
      expect((await list({ q: `${tag}%` })).total).toBe(0)

      await expectApiError(list({ sort: 'secretHash' }), 400)
      await expectApiError(list({ pageSize: '500' }), 400)
    })

    it('rejects malformed ids and bodies with the standard errors', async () => {
      staff ??= await user('Staff', 'staff.test')
      const api = apiClient({ cookie: staff.cookie })
      await expectApiError(api.json('GET', oauthServerApi.admin.application('app_unknown')), 404, 'not_found')
      await expectApiError(api.json('PATCH', oauthServerApi.admin.application('app_unknown'), { name: 'x' }), 404, 'not_found')
      const created = await createApp()
      await expectApiError(api.json('PATCH', oauthServerApi.admin.application(created.id), { priority: 'high' }), 400)
      await expectApiError(api.json('PATCH', oauthServerApi.admin.application(created.id), { clientType: 'public' }), 400, 'bad_request')
      // Who may: anonymous 401, members 403 with a code, before anything is looked up.
      await expectApiError(apiClient().json('POST', oauthServerApi.admin.revoke('app_unknown')), 401)
      const member = await user('Member')
      await expectApiError(apiClient({ cookie: member.cookie }).json('POST', oauthServerApi.admin.revoke(created.id)), 403, 'forbidden')
      await expectApiError(apiClient({ cookie: member.cookie }).json('GET', oauthServerApi.admin.application('app_unknown')), 403, 'forbidden')
    })

    it('renders the admin pages: one heading, tabs, a row menu per application', async () => {
      const created = await createApp({ name: 'Menu app' })
      const response = await fetch('/admin/oauth', { headers: { cookie: staff.cookie } })
      expect(response.status).toBe(200)
      const html = await response.text()
      expect(html.match(/<h1\b/g)).toHaveLength(1)
      expect(html).toMatch(/<h1[^>]*>(?:\s|<!--[^>]*-->)*OAuth(?:\s|<!--[^>]*-->)*</)
      expect(html).toContain('Add application')
      // The row menu trigger is labelled with the application it acts on.
      expect(html).toContain('aria-label="Actions for Menu app"')
      await ok(await json(staff.cookie, 'DELETE', oauthServerApi.admin.application(created.id)))

      // Applications and scopes share the heading; the active tab follows the route.
      const currentTabs = (page: string) => [...page.matchAll(/<a\b[^>]*>/g)].map(([tag]) => tag)
        .filter(tag => tag.includes('aria-current="page"')).map(tag => /href="([^"]*)"/.exec(tag)?.[1])
      expect(currentTabs(html)).toContain('/admin/oauth')
      expect(currentTabs(html)).not.toContain('/admin/oauth/scopes')
      const scopes = await fetch('/admin/oauth/scopes', { headers: { cookie: staff.cookie } })
      expect(scopes.status).toBe(200)
      const scopesHtml = await scopes.text()
      expect(scopesHtml.match(/<h1\b/g)).toHaveLength(1)
      expect(scopesHtml).toContain('Add scope')
      expect(currentTabs(scopesHtml)).toContain('/admin/oauth/scopes')
      expect(currentTabs(scopesHtml)).not.toContain('/admin/oauth')
      // The first render compiles the page in dev mode.
    }, 120_000)
  })

  describe('authorization code flow with PKCE', () => {
    it('refuses framing and only takes the consent decision as JSON', async () => {
      const app = await createApp()
      const query = authorizeQuery(app.clientId, pkce().challenge)
      // (The fixture has no consent page: the middleware covers its path the same way.)
      for (const path of [oidc.authorize]) {
        const response = await fetch(`${path}?${query}`, { headers: { cookie: staff.cookie }, redirect: 'manual' })
        expect(response.headers.get('content-security-policy'), path).toBe('frame-ancestors \'none\'')
        expect(response.headers.get('x-frame-options'), path).toBe('DENY')
      }
      expect((await fetch(oidc.jwks)).headers.get('x-frame-options')).toBeNull()

      const body = { ...Object.fromEntries(query), approved: true }
      for (const type of ['text/plain', 'application/x-www-form-urlencoded', undefined]) {
        const response = await fetch(oidc.authorize, { method: 'POST', headers: { cookie: staff.cookie, ...(type ? { 'content-type': type } : {}) }, body: JSON.stringify(body) })
        expect(response.status, String(type)).toBe(415)
        expect((await response.json() as Json).data.code).toBe('unsupported_media_type')
      }
      await ok(await json(staff.cookie, 'POST', oidc.authorize, body))
    })

    it('rejects invalid requests before anything is redirected', async () => {
      const app = await createApp()
      const { challenge } = pkce()
      const get = (query: URLSearchParams) => fetch(`${oidc.authorize}?${query}`, { redirect: 'manual' })
      expect((await get(authorizeQuery(app.clientId, challenge, { redirect_uri: 'https://evil.example.com/auth/frigear' }))).status).toBe(400)
      expect((await get(authorizeQuery('app_unknown', challenge))).status).toBe(400)
      const plain = await get(authorizeQuery(app.clientId, challenge, { code_challenge_method: 'plain' }))
      expect(plain.status).toBe(400)
      expect(await plain.text()).toContain('Invalid authorization request: code_challenge_method')
      const consent = await json(staff.cookie, 'GET', `${oauthServerApi.consent}?${authorizeQuery(app.clientId, challenge, { response_type: 'token' })}`)
      expect(consent.status).toBe(400)
      expect((await consent.json() as Json).statusMessage).toContain('Invalid authorization request: response_type')
    })

    it('answers unknown scopes with an invalid_scope redirect (RFC 6749 §4.1.2.1), signed in or not', async () => {
      const app = await createApp()
      const query = authorizeQuery(app.clientId, pkce().challenge, { scope: 'openid nope' })
      for (const cookie of [undefined, staff.cookie]) {
        const response = await fetch(`${oidc.authorize}?${query}`, { headers: cookie ? { cookie } : {}, redirect: 'manual' })
        expect(response.status).toBe(302)
        const location = new URL(response.headers.get('location')!)
        expect(`${location.origin}${location.pathname}`).toBe(CALLBACK)
        expect(location.searchParams.get('error')).toBe('invalid_scope')
        expect(location.searchParams.get('state')).toBe('state-123')
        expect(location.searchParams.get('code')).toBeNull()
      }
      // The consent data and the approval refuse it too.
      await expectApiError(apiClient({ cookie: staff.cookie }).json('GET', `${oauthServerApi.consent}?${query}`), 400, 'invalid_scope')
      const decision = await ok(await json(staff.cookie, 'POST', oidc.authorize, { ...Object.fromEntries(query), approved: true }))
      expect(new URL(decision.redirectUrl).searchParams.get('error')).toBe('invalid_scope')
    })

    it('sends anonymous users to the login page and back', async () => {
      const app = await createApp()
      const query = authorizeQuery(app.clientId, pkce().challenge)
      const response = await fetch(`${oidc.authorize}?${query}`, { redirect: 'manual' })
      expect(response.status).toBe(302)
      expect(response.headers.get('location')).toBe(`/login?redirect=${encodeURIComponent(`${oidc.authorize}?${query}`)}`)
    })

    it('checks the role of the user', async () => {
      const app = await createApp({ allowedRoles: ['staff'] })
      const member = await user('Member')
      const nobody = await user('Nobody', 'nobody.test')
      const query = authorizeQuery(app.clientId, pkce().challenge)

      for (const denied of [member, nobody]) {
        const response = await fetch(`${oidc.authorize}?${query}`, { headers: { cookie: denied.cookie }, redirect: 'manual' })
        expect(response.status).toBe(403)
        // The consent page and the approval enforce it too, not just the entry point.
        expect((await json(denied.cookie, 'GET', `${oauthServerApi.consent}?${query}`)).status).toBe(403)
        expect((await json(denied.cookie, 'POST', oidc.authorize, { ...Object.fromEntries(query), approved: true })).status).toBe(403)
      }
      expect((await fetch(`${oidc.authorize}?${query}`, { headers: { cookie: staff.cookie }, redirect: 'manual' })).status).toBe(302)
    })

    it('lets everyone in when no roles are required, unless the host vetoes', async () => {
      const app = await createApp({ allowedRoles: [] })
      const nobody = await user('Nobody', 'nobody.test')
      const query = authorizeQuery(app.clientId, pkce().challenge)
      expect((await fetch(`${oidc.authorize}?${query}`, { headers: { cookie: nobody.cookie }, redirect: 'manual' })).status).toBe(302)

      const blocked = await registerUser('Blocked', `blocked${++counter}@member.test`)
      const response = await fetch(`${oidc.authorize}?${query}`, { headers: { cookie: blocked.cookie }, redirect: 'manual' })
      expect(response.status).toBe(403)
      expect(await response.text()).toContain('Blocked by policy.')
    })

    it('shows the consent data with the requested scopes', async () => {
      const app = await createApp()
      const query = authorizeQuery(app.clientId, pkce().challenge, { scope: 'openid email' })
      const consent = await ok(await json(staff.cookie, 'GET', `${oauthServerApi.consent}?${query}`))
      expect(consent.application).toMatchObject({ id: app.clientId, name: app.name })
      expect(consent.scope).toEqual(['openid', 'email'])
      expect(consent.unavailable).toEqual([])
      expect((await json(undefined, 'GET', `${oauthServerApi.consent}?${query}`)).status).toBe(401)
    })

    it('describes the requested scopes for the consent screen', async () => {
      const app = await createApp()
      const query = authorizeQuery(app.clientId, pkce().challenge, { scope: 'openid groups oauth:read' })
      const consent = await ok(await json(staff.cookie, 'GET', `${oauthServerApi.consent}?${query}`))
      expect(consent.scopes).toEqual([
        { name: 'openid' },
        // A named scope's own details; a permission scope shows the permission's label.
        { name: 'groups', label: 'Your groups', description: 'Which groups you belong to', icon: 'i-lucide-users' },
        { name: 'oauth:read', label: 'See which applications you can sign in to', labelKey: 'oauthServer.permissions.read' },
      ])
    })

    it('keeps the host\'s own label for a permission a module translates', async () => {
      const app = await createApp()
      const query = authorizeQuery(app.clientId, pkce().challenge, { scope: 'openid profile:read' })
      const consent = await ok(await json(staff.cookie, 'GET', `${oauthServerApi.consent}?${query}`))
      expect([...consent.scopes, ...consent.unavailable]).toEqual([{ name: 'openid' }, { name: 'profile:read', label: 'Read who you are' }])
    })

    it('grants a staff scope to staff, and shows it as unavailable to everyone else', async () => {
      const app = await createApp({ allowedRoles: [] })
      const member = await user('Plain')
      staff ??= await user('Staff', 'staff.test')
      const tokensFor = async (session: Session) => {
        const { verifier, challenge } = pkce()
        const query = authorizeQuery(app.clientId, challenge, { scope: 'openid inventory:read' })
        const consent = await ok(await json(session.cookie, 'GET', `${oauthServerApi.consent}?${query}`))
        const code = await authorizeCode(session, app.clientId, challenge, { scope: 'openid inventory:read' })
        const tokens = await ok(await tokenRequest(app, { grant_type: 'authorization_code', code, redirect_uri: CALLBACK, code_verifier: verifier }))
        return { consent, tokens }
      }
      const bearer = (token: string, method = 'GET') => fetch('/api/test/inventory', { method, headers: { authorization: `Bearer ${token}` } })

      const plain = await tokensFor(member)
      expect(plain.consent.scope).toEqual(['openid'])
      expect(plain.consent.unavailable).toEqual([{ name: 'inventory:read', description: 'See the inventory', service: 'Inventory' }])
      expect(plain.tokens.scope).toBe('openid')
      expect(decodeJwt(plain.tokens.access_token).permissions).toEqual([])
      const refused = await bearer(plain.tokens.access_token)
      expect(refused.status).toBe(403)
      expect(await refused.json()).toMatchObject({ data: { code: 'insufficient_scope' } })

      const granted = await tokensFor(staff)
      expect(granted.consent.scope).toEqual(['openid', 'inventory:read'])
      expect(granted.consent.unavailable).toEqual([])
      expect(granted.tokens.scope).toBe('openid inventory:read')
      expect(decodeJwt(granted.tokens.access_token).permissions).toEqual(['inventory:read'])
      const list = await bearer(granted.tokens.access_token)
      expect(list.status, await list.clone().text()).toBe(200)
      // Reading is all the scope opens up: changes still need a session.
      const patch = await bearer(granted.tokens.access_token, 'PATCH')
      expect(patch.status).toBe(403)
      expect(await patch.json()).toMatchObject({ data: { code: 'session_required' } })
      expect((await fetch('/api/test/inventory', { method: 'PATCH', headers: { cookie: staff.cookie } })).status).toBe(200)
    })

    it('returns access_denied to the application when the user declines', async () => {
      const app = await createApp()
      const query = authorizeQuery(app.clientId, pkce().challenge)
      const { redirectUrl } = await ok(await json(staff.cookie, 'POST', oidc.authorize, { ...Object.fromEntries(query), approved: false }))
      const url = new URL(redirectUrl)
      expect(url.searchParams.get('error')).toBe('access_denied')
      expect(url.searchParams.get('state')).toBe('state-123')
      expect(url.searchParams.get('code')).toBeNull()
    })

    it('exchanges the code for verifiable, host-enriched tokens', async () => {
      const app = await createApp()
      const { verifier, challenge } = pkce()
      const code = await authorizeCode(staff, app.clientId, challenge, { scope: 'openid profile email groups', nonce: 'nonce-1' })

      // Wrong secret, wrong verifier and wrong redirect all fail, and each attempt burns the code.
      const bad = await form(oidc.token, { grant_type: 'authorization_code', code, redirect_uri: CALLBACK, code_verifier: verifier }, { authorization: basic(app.clientId, 'wrong') })
      expect(bad.status).toBe(401)
      expect(bad.headers.get('www-authenticate')).toBe('Basic')
      expect(await bad.json()).toMatchObject({ error: 'invalid_client' })

      const wrongVerifier = await authorizeCode(staff, app.clientId, challenge)
      const mismatch = await tokenRequest(app, { grant_type: 'authorization_code', code: wrongVerifier, redirect_uri: CALLBACK, code_verifier: pkce().verifier })
      expect(mismatch.status).toBe(400)
      expect(await mismatch.json()).toMatchObject({ error: 'invalid_grant' })

      const response = await tokenRequest(app, { grant_type: 'authorization_code', code, redirect_uri: CALLBACK, code_verifier: verifier })
      expect(response.status, await response.clone().text()).toBe(200)
      expect(response.headers.get('cache-control')).toBe('no-store')
      const tokens = await response.json() as Json
      expect(tokens).toMatchObject({ token_type: 'Bearer', expires_in: 600, scope: 'openid profile email groups' })

      // The code is single use.
      const replay = await tokenRequest(app, { grant_type: 'authorization_code', code, redirect_uri: CALLBACK, code_verifier: verifier })
      expect(replay.status).toBe(400)

      const jwks = createLocalJWKSet(await $fetch<Json>(oidc.jwks) as never)
      const { payload, protectedHeader } = await jwtVerify(tokens.id_token, jwks, { issuer: 'https://id.example.test', audience: app.clientId })
      expect(protectedHeader).toMatchObject({ alg: 'RS256', kid: 'key-1' })
      expect(payload).toMatchObject({
        'sub': String(staff.id),
        'nonce': 'nonce-1',
        'name': expect.stringMatching(/^Staff/),
        'email': expect.stringMatching(/@staff\.test$/),
        // Registered without a confirmed address.
        'email_verified': false,
        'role': 'staff',
        'https://frigear.test/claims/role': 'staff',
        // The effective roles: assigned plus inherited and default ones.
        'groups': ['member', 'staff', 'user'],
      })
      // Nor `permissions`: the host hook tried.
      expect(payload.permissions).toBeUndefined()
      expect(payload.auth_time).toBeTypeOf('number')

      // Registered claims cannot be overwritten by the host hook.
      expect(payload.sub).not.toBe('attacker')

      // Access tokens stay bare: no identity claims, and a distinct type.
      expect(decodeProtectedHeader(tokens.access_token).typ).toBe('at+jwt')
      const access = decodeJwt(tokens.access_token)
      expect(access).toMatchObject({ sub: String(staff.id), client_id: app.clientId, scope: 'openid profile email groups' })
      // What the scopes stand for, frozen; never what the host hook tried to add.
      expect(access.permissions).toEqual(['groups:read'])
      expect(access.email).toBeUndefined()
      expect(access.name).toBeUndefined()

      const issued = await $fetch<Json[]>('/api/test/issued')
      expect(issued).toContainEqual({ applicationId: app.clientId, grant: 'authorization_code' })
    })

    it('serves userinfo for access tokens only, filtered by scope', async () => {
      const app = await createApp()
      const { verifier, challenge } = pkce()
      const code = await authorizeCode(staff, app.clientId, challenge, { scope: 'openid email' })
      const tokens = await (await tokenRequest(app, { grant_type: 'authorization_code', code, redirect_uri: CALLBACK, code_verifier: verifier })).json() as Json

      const userinfo = await $fetch<Json>(oidc.userinfo, { headers: { authorization: `Bearer ${tokens.access_token}` } })
      expect(userinfo).toMatchObject({ sub: String(staff.id), email: expect.stringMatching(/@staff\.test$/), email_verified: false, role: 'staff' })
      expect(userinfo.name).toBeUndefined()

      expect((await fetch(oidc.userinfo)).status).toBe(401)
      expect((await fetch(oidc.userinfo, { headers: { authorization: `Bearer ${tokens.id_token}` } })).status).toBe(401)
      expect((await fetch(oidc.userinfo, { headers: { authorization: 'Bearer garbage' } })).status).toBe(401)
    })

    it('accepts client credentials in the body too', async () => {
      const app = await createApp()
      const { verifier, challenge } = pkce()
      const code = await authorizeCode(staff, app.clientId, challenge)
      const response = await form(oidc.token, { grant_type: 'authorization_code', code, redirect_uri: CALLBACK, code_verifier: verifier, client_id: app.clientId, client_secret: app.clientSecret })
      expect(response.status, await response.clone().text()).toBe(200)
    })
  })

  describe('OIDC re-authentication (prompt, max_age)', () => {
    const login = async (email: string) => {
      const response = await json(undefined, 'POST', authApi.login, { email, password: 'supersecret123' })
      expect(response.status, await response.clone().text()).toBe(200)
      return response.headers.get('set-cookie')!
    }
    const staffUser = async () => {
      const email = `reauth${++counter}@staff.test`
      return { ...await registerUser('Staff', email), email }
    }
    // The session as if it had signed in `seconds` ago.
    const age = async (cookie: string, seconds: number) => {
      const response = await json(cookie, 'POST', '/api/test/age-session', { seconds })
      expect(response.status, await response.clone().text()).toBe(200)
      return response.headers.get('set-cookie')!
    }
    const entry = (query: URLSearchParams, cookie?: string) =>
      fetch(`${oidc.authorize}?${query}`, { headers: cookie ? { cookie } : {}, redirect: 'manual' })
    // The request a login redirect continues with: the one sent, plus the re-authentication marker.
    const continuation = (response: Response, sent: URLSearchParams) => {
      expect(response.status).toBe(302)
      const location = new URL(response.headers.get('location')!, 'http://localhost')
      expect(location.pathname).toBe('/login')
      const back = new URL(location.searchParams.get('redirect')!, 'http://localhost')
      expect(back.pathname).toBe(oidc.authorize)
      const marker = back.searchParams.get('reauth')
      expect(marker).toMatch(/^\d+\.[0-9a-f]{64}$/)
      back.searchParams.delete('reauth')
      expect(Object.fromEntries(back.searchParams)).toEqual(Object.fromEntries(sent))
      back.searchParams.set('reauth', marker!)
      return back.searchParams
    }
    const consentPage = (response: Response, query: URLSearchParams) => {
      expect(response.status).toBe(302)
      expect(response.headers.get('location')).toBe(`/authorize?${query}`)
    }
    const signedIn = async (cookie: string) => (await (await fetch('/api/_auth/session', { headers: { cookie } })).json() as Json).user?.id
    const callbackError = (response: Response) => {
      expect(response.status).toBe(302)
      const location = new URL(response.headers.get('location')!)
      expect(`${location.origin}${location.pathname}`).toBe(CALLBACK)
      expect(location.searchParams.get('state')).toBe('state-123')
      expect(location.searchParams.get('iss')).toBe('https://id.example.test')
      expect(location.searchParams.get('code')).toBeNull()
      return location.searchParams.get('error')
    }
    async function idTokenFor(app: Json, cookie: string, query: URLSearchParams, verifier: string) {
      const decision = await ok(await json(cookie, 'POST', oidc.authorize, { ...Object.fromEntries(query), approved: true }))
      const code = new URL(decision.redirectUrl).searchParams.get('code')!
      expect(code, decision.redirectUrl).toBeTruthy()
      const tokens = await ok(await tokenRequest(app, { grant_type: 'authorization_code', code, redirect_uri: CALLBACK, code_verifier: verifier }))
      return { ...decodeJwt(tokens.id_token), refreshToken: tokens.refresh_token as string, refreshExpiresIn: tokens.refresh_token_expires_in as number }
    }

    it('counts the refresh lifetime from the approval, and gives every ID token the sign-in time as auth_time', async () => {
      const DAY = 24 * 60 * 60
      const app = await createApp({ refreshIdleTtl: 30 * DAY, refreshMaxAge: DAY })
      const member = await staffUser()
      // Signed in to the site two days ago: longer than the application's maxAge.
      const aged = await age(member.cookie, 2 * DAY)
      const { verifier, challenge } = pkce()
      const idToken = await idTokenFor(app, aged, authorizeQuery(app.clientId, challenge, { scope: 'openid' }), verifier)
      const signedInAt = Math.floor(Date.now() / 1000) - 2 * DAY
      expect(idToken.auth_time).toBeGreaterThanOrEqual(signedInAt - 5)
      expect(idToken.auth_time).toBeLessThanOrEqual(signedInAt + 5)
      expect(idToken.refreshExpiresIn).toBeGreaterThan(DAY - 60)

      const refreshed = await ok(await tokenRequest(app, { grant_type: 'refresh_token', refresh_token: idToken.refreshToken }))
      expect(refreshed.refresh_token_expires_in).toBeGreaterThan(DAY - 60)
      expect(decodeJwt(refreshed.id_token).auth_time).toBe(idToken.auth_time)
    })

    it('prompt=login asks for a sign-in, and continues after it without asking again', async () => {
      const app = await createApp()
      const member = await staffUser()
      const { verifier, challenge } = pkce()
      const query = authorizeQuery(app.clientId, challenge, { scope: 'openid', prompt: 'login' })

      const first = await entry(query, member.cookie)
      const continued = continuation(first, query)
      // Approving with the session from before the marker sends the browser back to the entry point.
      for (const sent of [query, continued]) {
        const stale = await ok(await json(member.cookie, 'POST', oidc.authorize, { ...Object.fromEntries(sent), approved: true }))
        expect(stale.redirectUrl).toMatch(new RegExp(`^${oidc.authorize}\\?.*prompt=login`))
      }

      const before = Math.floor(Date.now() / 1000)
      const fresh = await login(member.email)
      // The loop guard: the request comes back with its marker, and the sign-in since then meets it.
      consentPage(await entry(continued, fresh), continued)
      const idToken = await idTokenFor(app, fresh, continued, verifier)
      expect(idToken.auth_time).toBeGreaterThanOrEqual(before)

      // The grant keeps the sign-in time: an ID token from a refresh carries the same auth_time.
      const refreshed = await ok(await tokenRequest(app, { grant_type: 'refresh_token', refresh_token: idToken.refreshToken }))
      expect(decodeJwt(refreshed.id_token).auth_time).toBe(idToken.auth_time)

      // A marker that was changed, or belongs to another request, does not count.
      const forged = new URLSearchParams(continued)
      forged.set('reauth', continued.get('reauth')!.replace(/^\d+/, '0'))
      continuation(await entry(forged, fresh), query)
      const other = new URLSearchParams(continued)
      other.set('state', 'another-state')
      continuation(await entry(other, fresh), authorizeQuery(app.clientId, challenge, { scope: 'openid', prompt: 'login', state: 'another-state' }))
    })

    it('keeps the old session when the re-authentication is cancelled: no app can sign anyone out', async () => {
      const app = await createApp()
      const member = await staffUser()
      const { challenge } = pkce()
      const query = authorizeQuery(app.clientId, challenge, { prompt: 'login' })

      const first = await entry(query, member.cookie)
      expect(first.headers.get('set-cookie') ?? '').not.toMatch(/max-age=0|expires=thu, 01 jan 1970/i)
      const continued = continuation(first, query)
      // The user went back instead of signing in: still signed in to the site, and the request still asks.
      expect(await signedIn(member.cookie)).toBe(member.id)
      continuation(await entry(continued, member.cookie), query)
      consentPage(await entry(authorizeQuery(app.clientId, challenge), member.cookie), authorizeQuery(app.clientId, challenge))
    })

    it('prompt=login without a session goes to the login page once', async () => {
      const app = await createApp()
      const member = await staffUser()
      const { challenge } = pkce()
      const query = authorizeQuery(app.clientId, challenge, { prompt: 'login consent' })
      const continued = continuation(await entry(query), query)
      consentPage(await entry(continued, await login(member.email)), continued)
    })

    it('max_age asks again for an older sign-in (max_age=0 always), and auth_time is the sign-in time', async () => {
      const app = await createApp()
      const member = await staffUser()
      const aged = await age(member.cookie, 120)
      const { verifier, challenge } = pkce()

      for (const maxAge of ['60', '0']) {
        const sent = authorizeQuery(app.clientId, challenge, { max_age: maxAge })
        const continued = continuation(await entry(sent, aged), sent)
        consentPage(await entry(continued, await login(member.email)), continued)
      }

      const query = authorizeQuery(app.clientId, challenge, { scope: 'openid', max_age: '600' })
      consentPage(await entry(query, aged), query)
      const idToken = await idTokenFor(app, aged, query, verifier)
      const signedInAt = Math.floor(Date.now() / 1000) - 120
      expect(idToken.auth_time).toBeGreaterThanOrEqual(signedInAt - 5)
      expect(idToken.auth_time).toBeLessThanOrEqual(signedInAt + 5)

      // The approval checks it too: a sign-in that grew too old on the consent page goes back to the entry point.
      const tooOld = authorizeQuery(app.clientId, challenge, { max_age: '60' })
      const decision = await ok(await json(aged, 'POST', oidc.authorize, { ...Object.fromEntries(tooOld), approved: true }))
      expect(decision.redirectUrl).toBe(`${oidc.authorize}?${tooOld}`)
      // A malformed max_age is a bad request.
      expect((await entry(authorizeQuery(app.clientId, challenge, { max_age: '-1' }), aged)).status).toBe(400)
    })

    it('prompt=none shows no page: login_required, consent_required, invalid_request', async () => {
      const app = await createApp()
      const member = await staffUser()
      const { challenge } = pkce()
      const none = (extra: Record<string, string> = {}) => authorizeQuery(app.clientId, challenge, { prompt: 'none', ...extra })

      expect(callbackError(await entry(none()))).toBe('login_required')
      expect(callbackError(await entry(none({ max_age: '60' }), await age(member.cookie, 120)))).toBe('login_required')
      expect(callbackError(await entry(none(), member.cookie))).toBe('consent_required')
      expect(callbackError(await entry(none({ prompt: 'none login' }), member.cookie))).toBe('invalid_request')
    })

    it('keeps prompt=consent (and ignores select_account): the consent page as before', async () => {
      const app = await createApp()
      const member = await staffUser()
      for (const prompt of ['consent', 'select_account']) {
        const query = authorizeQuery(app.clientId, pkce().challenge, { prompt })
        const response = await entry(query, member.cookie)
        expect(response.headers.get('location'), prompt).toBe(`/authorize?${query}`)
      }
    })
  })

  describe('refresh tokens', () => {
    async function signIn(app: Json) {
      const { verifier, challenge } = pkce()
      const code = await authorizeCode(staff, app.clientId, challenge)
      return await (await tokenRequest(app, { grant_type: 'authorization_code', code, redirect_uri: CALLBACK, code_verifier: verifier })).json() as Json
    }
    const refresh = (app: Json, token: string) => tokenRequest(app, { grant_type: 'refresh_token', refresh_token: token })

    it('rotates, and revokes the whole family when an old token is replayed', async () => {
      const app = await createApp()
      const first = await signIn(app)

      const second = await ok(await refresh(app, first.refresh_token))
      expect(second.refresh_token).not.toBe(first.refresh_token)
      expect(second.access_token).toBeTypeOf('string')
      expect(second.id_token).toBeTypeOf('string') // `openid` is part of the scope

      const replay = await refresh(app, first.refresh_token)
      expect(replay.status).toBe(400)
      expect(await replay.json()).toMatchObject({ error: 'invalid_grant' })
      // The replay was treated as theft: the newest token of the family is dead too.
      expect((await refresh(app, second.refresh_token)).status).toBe(400)
    })

    it('revokes on request and ignores unknown tokens', async () => {
      const app = await createApp()
      const tokens = await signIn(app)
      const revoke = (token: string) => form(oidc.revoke, { token }, { authorization: basic(app.clientId, app.clientSecret) })
      expect((await revoke(tokens.refresh_token)).status).toBe(200)
      expect((await revoke('unknown')).status).toBe(200)
      expect((await refresh(app, tokens.refresh_token)).status).toBe(400)
      expect((await form(oidc.revoke, { token: 'x' }, { authorization: basic(app.clientId, 'wrong') })).status).toBe(401)
    })

    it('answers malformed token and revocation bodies with the RFC 6749 error, not the validation error', async () => {
      const app = await createApp()
      const auth = { authorization: basic(app.clientId, app.clientSecret) }
      const send = (path: string, body: string, contentType = 'application/json') => fetch(path, {
        method: 'POST',
        headers: { 'content-type': contentType, ...auth },
        body,
      })
      for (const path of [oidc.token, oidc.revoke]) {
        for (const response of [
          await send(path, JSON.stringify({ grant_type: 'refresh_token', refresh_token: 42, token: ['a'] })),
          await send(path, '{ not json'),
          await send(path, new URLSearchParams([['token', 'a'], ['token', 'b'], ['grant_type', 'x'], ['grant_type', 'y']]).toString(), 'application/x-www-form-urlencoded'),
        ]) {
          expect(response.status, path).toBe(400)
          expect(response.headers.get('cache-control')).toBe('no-store')
          const body = await response.json() as Json
          expect(Object.keys(body).sort(), path).toEqual(['error', 'error_description'])
          expect(body.error).toBe('invalid_request')
          expect(typeof body.error_description).toBe('string')
        }
      }
      // A well-formed body without the grant's fields is still the grant's own invalid_request.
      const missing = await tokenRequest(app, { grant_type: 'refresh_token' })
      expect(missing.status).toBe(400)
      expect(await missing.json()).toEqual({ error: 'invalid_request', error_description: 'refresh_token is required.' })
    })

    it('stops refreshing when the application is disabled, the secret replaced or everyone signed out', async () => {
      const app = await createApp()
      const tokens = await signIn(app)
      const admin = (method: string, path: string, body?: unknown) => json(staff.cookie, method, `${oauthServerApi.admin.application(app.id)}${path}`, body)

      await ok(await admin('PATCH', '', { isActive: false }))
      const disabled = await refresh(app, tokens.refresh_token)
      expect(disabled.status).toBe(400)
      expect((await fetch(`${oidc.authorize}?${authorizeQuery(app.clientId, pkce().challenge)}`, { headers: { cookie: staff.cookie }, redirect: 'manual' })).status).toBe(400)
      await ok(await admin('PATCH', '', { isActive: true }))

      const fresh = await signIn(app)
      const { clientSecret, issuer } = await apiClient({ cookie: staff.cookie }).json<Json>('POST', oauthServerApi.admin.rotateSecret(app.id))
      expect(issuer).toMatch(/^https?:\/\/\S+[^/]$/)
      expect((await refresh(app, fresh.refresh_token)).status).toBe(401) // old secret
      expect((await form(oidc.token, { grant_type: 'refresh_token', refresh_token: fresh.refresh_token }, { authorization: basic(app.clientId, clientSecret) })).status).toBe(400) // revoked with the secret

      const again = await signIn({ ...app, clientSecret })
      const before = await apiClient({ cookie: staff.cookie }).json<Json>('GET', oauthServerApi.admin.application(app.id))
      expect(before.activeGrants).toBeGreaterThan(0)
      // Signing everyone out answers the application, now with nobody signed in.
      const revoked = await apiClient({ cookie: staff.cookie }).json<Json>('POST', oauthServerApi.admin.revoke(app.id))
      expect(revoked).toMatchObject({ id: app.id, name: app.name, activeGrants: 0, callbackUrl: CALLBACK })
      expect(revoked.secretHash).toBeUndefined()
      expect((await form(oidc.token, { grant_type: 'refresh_token', refresh_token: again.refresh_token }, { authorization: basic(app.clientId, clientSecret) })).status).toBe(400)
    })
  })

  describe('public clients (native apps and single-page apps)', () => {
    const NATIVE = 'com.example.app:/callback'
    const WEBVIEW = 'capacitor://localhost/auth/callback'
    const publicApp = (overrides: Json = {}) => createApp({ clientType: 'public', redirectUris: [NATIVE, WEBVIEW], ...overrides })

    /** Approves an authorization request and returns the code the app receives on its redirect URI. */
    async function nativeCode(app: Json, challenge: string, redirectUri = NATIVE, extra: Record<string, string> = {}) {
      const query = authorizeQuery(app.clientId, challenge, { redirect_uri: redirectUri, ...extra })
      const response = await json(staff.cookie, 'POST', oidc.authorize, { ...Object.fromEntries(query), approved: true })
      const decision = await ok(response)
      const redirect = new URL(decision.redirectUrl)
      expect(redirect.protocol + redirect.pathname).toBe(new URL(redirectUri).protocol + new URL(redirectUri).pathname)
      expect(redirect.searchParams.get('state')).toBe('state-123')
      return redirect.searchParams.get('code')!
    }

    /** A public client identifies itself with `client_id` only. */
    const publicToken = (app: Json, body: Record<string, string>) => form(oidc.token, { client_id: app.clientId, ...body })

    async function signIn(app: Json, redirectUri = NATIVE, scope?: string) {
      const { verifier, challenge } = pkce()
      const code = await nativeCode(app, challenge, redirectUri, scope ? { scope } : {})
      return await ok(await publicToken(app, { grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier })) as Json
    }

    it('registers without a secret, shows it as public, and has nothing to rotate', async () => {
      const app = await publicApp()
      expect(app).toMatchObject({ clientType: 'public', clientSecret: null, redirectUris: [NATIVE, WEBVIEW] })
      expect(app.secretHash).toBeUndefined()

      const list = await apiClient({ cookie: staff.cookie }).json<Json>('GET', `${oauthServerApi.admin.applications}?q=${app.id}`)
      expect(list.items).toEqual([expect.objectContaining({ id: app.id, clientType: 'public' })])

      const rotate = await json(staff.cookie, 'POST', oauthServerApi.admin.rotateSecret(app.id))
      expect(rotate.status).toBe(400)
    })

    it('registers a native app without a website, which then signs in with its redirect URIs only', async () => {
      const app = await publicApp({ websiteUrl: null })
      expect(app).toMatchObject({ clientType: 'public', websiteUrl: null, callbackUrl: null })
      expect((await signIn(app, NATIVE)).token_type).toBe('Bearer')

      const post = (body: Json) => json(staff.cookie, 'POST', oauthServerApi.admin.applications, { name: 'x', ...body })
      expect((await post({ clientType: 'public', websiteUrl: '' })).status).toBe(400) // nothing to redirect to
      expect((await post({ clientType: 'confidential', websiteUrl: '', redirectUris: ['https://app.example.com/cb'] })).status).toBe(400)
      // Clearing the website of a public client keeps working as long as it has redirect URIs.
      const pub = await publicApp()
      const patch = (body: Json) => json(staff.cookie, 'PATCH', oauthServerApi.admin.application(pub.id), body)
      expect(await ok(await patch({ websiteUrl: '' }))).toMatchObject({ websiteUrl: null, callbackUrl: null })
      expect((await patch({ redirectUris: [] })).status).toBe(400)
    })

    it('refuses a preview URL pattern on a public client', async () => {
      const post = (body: Json) => json(staff.cookie, 'POST', oauthServerApi.admin.applications, { name: 'x', ...body })
      expect((await post({ clientType: 'public', websiteUrl: 'https://app.example.com', previewUrlPattern: 'https://*.x.dev' })).status).toBe(400)
      const pub = await publicApp()
      const patch = (id: string, body: Json) => json(staff.cookie, 'PATCH', oauthServerApi.admin.application(id), body)
      expect((await patch(pub.id, { previewUrlPattern: 'https://*.x.dev' })).status).toBe(400)
      expect(await ok(await patch(pub.id, { previewUrlPattern: null }))).toMatchObject({ previewUrlPattern: null })
      const confidential = await createApp()
      expect(await ok(await patch(confidential.id, { previewUrlPattern: 'https://*.x.dev' }))).toMatchObject({ previewUrlPattern: 'https://*.x.dev' })
    })

    it('defaults to confidential, with a secret, and keeps the type fixed', async () => {
      const confidential = await createApp()
      expect(confidential).toMatchObject({ clientType: 'confidential' })
      expect(confidential.clientSecret).toHaveLength(64)

      const patch = (id: string, body: Json) => json(staff.cookie, 'PATCH', oauthServerApi.admin.application(id), body)
      expect((await patch(confidential.id, { clientType: 'public' })).status).toBe(400)
      const pub = await publicApp()
      expect((await patch(pub.id, { clientType: 'confidential' })).status).toBe(400)
      // Sending the unchanged type, as the admin form does, is fine.
      expect(await ok(await patch(pub.id, { clientType: 'public', name: 'Renamed' }))).toMatchObject({ name: 'Renamed', clientType: 'public' })
    })

    it('limits native redirect URIs to public clients and refuses dangerous schemes', async () => {
      staff ??= await user('Staff', 'staff.test')
      const post = (body: Json) => json(staff.cookie, 'POST', oauthServerApi.admin.applications, { name: 'x', websiteUrl: 'https://app.example.com', ...body })
      expect((await post({ redirectUris: [NATIVE] })).status).toBe(400) // confidential
      expect((await post({ clientType: 'confidential', redirectUris: [WEBVIEW] })).status).toBe(400)
      for (const uri of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'com.example.*:/cb', 'com.example.app:/cb#frag', 'http://app.example.com/cb']) {
        expect((await post({ clientType: 'public', redirectUris: [uri] })).status, uri).toBe(400)
      }
      expect((await post({ clientType: 'public', redirectUris: ['https://app.example.com/cb', 'http://localhost:3000/cb'] })).status).toBe(201)

      const confidential = await createApp()
      const patch = await json(staff.cookie, 'PATCH', oauthServerApi.admin.application(confidential.id), { redirectUris: [NATIVE] })
      expect(patch.status).toBe(400)
      const pub = await publicApp()
      expect(await ok(await json(staff.cookie, 'PATCH', oauthServerApi.admin.application(pub.id), { redirectUris: [NATIVE, 'com.example.other:/cb'] })))
        .toMatchObject({ redirectUris: [NATIVE, 'com.example.other:/cb'] })
    })

    it('only redirects to registered native URIs, and still requires PKCE', async () => {
      const app = await publicApp()
      const { challenge } = pkce()
      for (const uri of ['com.example.app:/other', 'com.example.app:/callback/extra', 'com.evil.app:/callback', 'https://evil.example.com/cb']) {
        const response = await json(staff.cookie, 'POST', oidc.authorize, { ...Object.fromEntries(authorizeQuery(app.clientId, challenge, { redirect_uri: uri })), approved: true })
        expect(response.status, uri).toBe(400)
      }
      const noChallenge = await json(staff.cookie, 'POST', oidc.authorize, { client_id: app.clientId, redirect_uri: NATIVE, response_type: 'code', state: 'state-123', approved: true })
      expect(noChallenge.status).toBe(400)
      const plain = await json(staff.cookie, 'POST', oidc.authorize, { ...Object.fromEntries(authorizeQuery(app.clientId, challenge, { code_challenge_method: 'plain' })), redirect_uri: NATIVE, approved: true })
      expect(plain.status).toBe(400)
    })

    it('exchanges the code with PKCE and no secret, and the token calls the API', async () => {
      const app = await publicApp()
      const tokens = await signIn(app, WEBVIEW, 'openid groups')
      expect(tokens).toMatchObject({ token_type: 'Bearer' })
      expect(tokens.refresh_token).toBeTypeOf('string')

      const me = await $fetch<Json>('/api/test/whoami', { headers: { authorization: `Bearer ${tokens.access_token}` } })
      expect(me).toMatchObject({ kind: 'oauth', userId: staff.id, clientId: app.clientId })
    })

    it('rejects a wrong verifier, a replayed code, and a different redirect_uri', async () => {
      const app = await publicApp()
      const { verifier, challenge } = pkce()

      const code = await nativeCode(app, challenge)
      const wrong = await publicToken(app, { grant_type: 'authorization_code', code, redirect_uri: NATIVE, code_verifier: pkce().verifier })
      expect(wrong.status).toBe(400)
      expect(await wrong.json()).toMatchObject({ error: 'invalid_grant' })
      // The code is burned by the failed attempt.
      expect((await publicToken(app, { grant_type: 'authorization_code', code, redirect_uri: NATIVE, code_verifier: verifier })).status).toBe(400)

      const other = await nativeCode(app, challenge)
      expect((await publicToken(app, { grant_type: 'authorization_code', code: other, redirect_uri: WEBVIEW, code_verifier: verifier })).status).toBe(400)

      const missing = await publicToken(app, { grant_type: 'authorization_code', code: await nativeCode(app, challenge), redirect_uri: NATIVE })
      expect(missing.status).toBe(400)
      expect(await missing.json()).toMatchObject({ error: 'invalid_request' })
    })

    it('does not accept a code issued to another client', async () => {
      const app = await publicApp()
      const intruder = await publicApp()
      const { verifier, challenge } = pkce()
      const code = await nativeCode(app, challenge)
      expect((await publicToken(intruder, { grant_type: 'authorization_code', code, redirect_uri: NATIVE, code_verifier: verifier })).status).toBe(400)
    })

    it('identifies clients correctly: no secret for public, never without one for confidential', async () => {
      const app = await publicApp()
      const { verifier, challenge } = pkce()
      const body = async () => ({ grant_type: 'authorization_code', code: await nativeCode(app, challenge), redirect_uri: NATIVE, code_verifier: verifier })

      // A secret sent to a public client is a misconfiguration: refused, not silently ignored.
      expect((await publicToken(app, { ...await body(), client_secret: 'anything' })).status).toBe(401)
      expect((await form(oidc.token, await body(), { authorization: basic(app.clientId, 'anything') })).status).toBe(401)
      // An empty secret (some libraries always send the field) and HTTP Basic without one are fine.
      expect((await publicToken(app, { ...await body(), client_secret: '' })).status).toBe(200)
      expect((await form(oidc.token, await body(), { authorization: basic(app.clientId, '') })).status).toBe(200)
      // No client at all.
      expect((await form(oidc.token, await body())).status).toBe(401)
      expect((await form(oidc.token, { ...await body(), client_id: 'app_unknown' })).status).toBe(401)

      // The same request with only a client_id fails for a confidential client.
      const confidential = await createApp()
      const code = await authorizeCode(staff, confidential.clientId, challenge)
      const response = await form(oidc.token, { client_id: confidential.clientId, grant_type: 'authorization_code', code, redirect_uri: CALLBACK, code_verifier: verifier })
      expect(response.status).toBe(401)
      expect(await response.json()).toMatchObject({ error: 'invalid_client' })
    })

    it('rotates refresh tokens without a secret, and a replay revokes the family', async () => {
      const app = await publicApp()
      const first = await signIn(app)
      const refresh = (token: string, client = app) => publicToken(client, { grant_type: 'refresh_token', refresh_token: token })

      const second = await ok(await refresh(first.refresh_token))
      expect(second.refresh_token).not.toBe(first.refresh_token)
      expect(second.access_token).toBeTypeOf('string')

      expect((await refresh(first.refresh_token)).status).toBe(400)
      expect((await refresh(second.refresh_token)).status).toBe(400) // theft response: the family is dead
    })

    it('binds refresh tokens and revocation to the client they were issued to', async () => {
      const app = await publicApp()
      const other = await publicApp()
      const tokens = await signIn(app)

      // Another public client knows nothing more than a client_id, so it must not be able to use or kill the token.
      expect((await publicToken(other, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token })).status).toBe(400)
      await ok(await form(oidc.revoke, { client_id: other.clientId, token: tokens.refresh_token }))
      const stillWorks = await publicToken(app, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token })
      expect(stillWorks.status, await stillWorks.clone().text()).toBe(200)
    })

    it('revokes on request without a secret', async () => {
      const app = await publicApp()
      const tokens = await signIn(app)
      await ok(await form(oidc.revoke, { client_id: app.clientId, token: tokens.refresh_token }))
      expect((await publicToken(app, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token })).status).toBe(400)

      expect((await form(oidc.revoke, { token: 'x' })).status).toBe(401)
      expect((await form(oidc.revoke, { client_id: app.clientId, client_secret: 'x', token: 'x' })).status).toBe(401)
      const confidential = await createApp()
      expect((await form(oidc.revoke, { client_id: confidential.clientId, token: 'x' })).status).toBe(401)
    })

    it('stops when the application is disabled', async () => {
      const app = await publicApp()
      const tokens = await signIn(app)
      await ok(await json(staff.cookie, 'PATCH', oauthServerApi.admin.application(app.id), { isActive: false }))
      expect((await publicToken(app, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token })).status).toBe(400)
      const { challenge } = pkce()
      const response = await json(staff.cookie, 'POST', oidc.authorize, { ...Object.fromEntries(authorizeQuery(app.clientId, challenge, { redirect_uri: NATIVE })), approved: true })
      expect(response.status).toBe(400)
    })
  })

  describe('one mobile app for every service (scope registry, shared audience)', () => {
    const MOBILE = 'nu.frigear.app:/callback'
    const SERVICES = 'openid profile vouchers:read vouchers:write shop:order inventory:read inventory:write'
    const mobileApp = () => createApp({ clientType: 'public', allowedRoles: [], redirectUris: [MOBILE] })

    /** The mobile app's sign-in: consent, then the code exchanged with PKCE and its `client_id` only. */
    async function signIn(app: Json, session: Session, scope = SERVICES) {
      const { verifier, challenge } = pkce()
      const query = authorizeQuery(app.clientId, challenge, { redirect_uri: MOBILE, scope })
      const consent = await ok(await json(session.cookie, 'GET', `${oauthServerApi.consent}?${query}`))
      const decision = await ok(await json(session.cookie, 'POST', oidc.authorize, { ...Object.fromEntries(query), approved: true }))
      const code = new URL(decision.redirectUrl).searchParams.get('code')!
      const tokens = await ok(await form(oidc.token, { client_id: app.clientId, grant_type: 'authorization_code', code, redirect_uri: MOBILE, code_verifier: verifier }))
      return { consent, tokens }
    }

    it('shows one consent with the scopes grouped by service, staff scopes for staff only', async () => {
      const app = await mobileApp()
      staff ??= await user('Staff', 'staff.test')
      const member = await user('Member')

      const forMember = (await signIn(app, member)).consent
      expect(forMember.scope).toEqual(['openid', 'profile', 'vouchers:read', 'vouchers:write', 'shop:order'])
      expect(forMember.unavailable.map((scope: Json) => scope.name)).toEqual(['inventory:read', 'inventory:write'])
      expect(forMember.groups).toEqual([
        { service: null, scopes: [{ name: 'openid' }, { name: 'profile' }] },
        { service: 'Vouchers', scopes: [
          { name: 'vouchers:read', description: 'See your vouchers', service: 'Vouchers' },
          { name: 'vouchers:write', description: 'Redeem your vouchers', service: 'Vouchers' },
        ] },
        { service: 'Shop', scopes: [{ name: 'shop:order', description: 'Place orders in the shop', service: 'Shop' }] },
      ])

      const forStaff = (await signIn(app, staff)).consent
      expect(forStaff.scope).toEqual(SERVICES.split(' '))
      expect(forStaff.groups.map((group: Json) => group.service)).toEqual([null, 'Vouchers', 'Shop', 'Inventory'])
      expect(forStaff.unavailable).toEqual([])
      expect(forStaff.groups[3].scopes).toEqual([
        { name: 'inventory:read', description: 'See the inventory', service: 'Inventory' },
        { name: 'inventory:write', description: 'Change the inventory', service: 'Inventory' },
      ])
    })

    it('refuses staff scopes to everyone else at grant time, and again at every refresh', async () => {
      const app = await mobileApp()
      const member = await user('Member')
      const { tokens } = await signIn(app, member)
      expect(tokens.scope).toBe('openid profile vouchers:read vouchers:write shop:order')
      expect(decodeJwt(tokens.access_token).scope).toBe(tokens.scope)

      // Asking for nothing but a staff scope leaves only what the user may hold.
      const only = await signIn(app, member, 'openid inventory:read')
      expect(only.tokens.scope).toBe('openid')

      const refreshed = await ok(await form(oidc.token, { client_id: app.clientId, grant_type: 'refresh_token', refresh_token: tokens.refresh_token }))
      expect(refreshed.scope).toBe(tokens.scope)
    })

    it('issues short-lived at+jwt access tokens for the shared audience, ID tokens for the app', async () => {
      const app = await mobileApp()
      staff ??= await user('Staff', 'staff.test')
      const { tokens } = await signIn(app, staff)
      expect(tokens).toMatchObject({ token_type: 'Bearer', expires_in: 600, scope: SERVICES })

      const jwks = createLocalJWKSet(await $fetch<Json>(oidc.jwks) as never)
      const { payload, protectedHeader } = await jwtVerify(tokens.access_token, jwks, {
        issuer: 'https://id.example.test',
        audience: 'frigear-services',
        typ: 'at+jwt',
      })
      expect(protectedHeader).toMatchObject({ alg: 'RS256', typ: 'at+jwt', kid: 'key-1' })
      // RFC 9068 claims, and still no identity claims.
      expect(payload).toMatchObject({ sub: String(staff.id), aud: 'frigear-services', client_id: app.clientId, scope: SERVICES })
      expect(payload.jti).toBeTypeOf('string')
      expect(payload.exp! - payload.iat!).toBe(600)
      expect(payload.name).toBeUndefined()

      // The ID token is for the app itself.
      const id = await jwtVerify(tokens.id_token, jwks, { issuer: 'https://id.example.test', audience: app.clientId })
      expect(id.payload.exp! - id.payload.iat!).toBe(600)

      // This server accepts its shared-audience tokens too (userinfo, its own API).
      expect(await $fetch<Json>(oidc.userinfo, { headers: { authorization: `Bearer ${tokens.access_token}` } })).toMatchObject({ sub: String(staff.id) })
    })

    it('rotates refresh tokens: every refresh a new pair, a replay ends the session', async () => {
      const app = await mobileApp()
      const member = await user('Member')
      const { tokens } = await signIn(app, member)
      const refresh = (token: string) => form(oidc.token, { client_id: app.clientId, grant_type: 'refresh_token', refresh_token: token })

      const second = await ok(await refresh(tokens.refresh_token))
      expect(second.refresh_token).not.toBe(tokens.refresh_token)
      expect(second.access_token).not.toBe(tokens.access_token)
      expect(decodeJwt(second.access_token)).toMatchObject({ aud: 'frigear-services', client_id: app.clientId })
      const third = await ok(await refresh(second.refresh_token))

      const replay = await refresh(tokens.refresh_token)
      expect(replay.status).toBe(400)
      expect(await replay.json()).toMatchObject({ error: 'invalid_grant' })
      expect((await refresh(third.refresh_token)).status).toBe(400)
    })
  })

  describe('CORS for browser clients on other origins', () => {
    const ALLOWED = 'capacitor://localhost'
    const preflight = (path: string, origin: string, method = 'POST') => fetch(path, {
      method: 'OPTIONS',
      headers: { 'origin': origin, 'access-control-request-method': method, 'access-control-request-headers': 'authorization, content-type' },
    })

    it('answers preflights of the token, revoke, userinfo and discovery endpoints for configured origins only', async () => {
      for (const [path, method] of [[oidc.token, 'POST'], [oidc.revoke, 'POST'], [oidc.userinfo, 'GET'], [oidc.configuration, 'GET'], [oidc.jwks, 'GET']] as const) {
        const response = await preflight(path, ALLOWED, method)
        expect(response.status, path).toBe(204)
        expect(response.headers.get('access-control-allow-origin'), path).toBe(ALLOWED)
        expect(response.headers.get('access-control-allow-methods'), path).toContain(method)
        expect(response.headers.get('access-control-allow-headers'), path).toContain('authorization')
        expect(response.headers.get('vary'), path).toContain('Origin')
        expect(response.headers.get('access-control-allow-credentials'), path).toBeNull()
      }
      expect((await preflight(oidc.token, 'https://app.example.com')).headers.get('access-control-allow-origin')).toBe('https://app.example.com')
    })

    it('answers a loopback IP on any port for `http://127.0.0.1:*`, echoing the exact origin', async () => {
      for (const origin of ['http://127.0.0.1:47615', 'http://127.0.0.1:51234']) {
        const response = await preflight(oidc.token, origin)
        expect(response.status, origin).toBe(204)
        expect(response.headers.get('access-control-allow-origin'), origin).toBe(origin)
      }
      for (const origin of ['http://localhost:47615', 'http://[::1]:47615', 'https://127.0.0.1:47615']) {
        expect((await preflight(oidc.token, origin)).headers.get('access-control-allow-origin'), origin).toBeNull()
      }
    })

    it('gives other origins nothing, and never uses a wildcard', async () => {
      for (const origin of ['https://evil.example.com', 'capacitor://localhost.evil.com', 'http://capacitor://localhost', 'null', '*']) {
        const response = await preflight(oidc.token, origin)
        expect(response.headers.get('access-control-allow-origin'), origin).toBeNull()
        expect(response.headers.get('access-control-allow-methods'), origin).toBeNull()
        expect(response.status, origin).not.toBe(204)
      }
    })

    it('adds the headers to real responses, and varies on Origin even without one', async () => {
      const app = await createApp()
      const response = await form(oidc.token, { grant_type: 'refresh_token', refresh_token: 'x' }, { authorization: basic(app.clientId, app.clientSecret), origin: ALLOWED })
      expect(response.headers.get('access-control-allow-origin')).toBe(ALLOWED)

      const discovery = await fetch(oidc.configuration, { headers: { origin: ALLOWED } })
      expect(discovery.headers.get('access-control-allow-origin')).toBe(ALLOWED)
      const plain = await fetch(oidc.configuration)
      expect(plain.headers.get('access-control-allow-origin')).toBeNull()
      expect(plain.headers.get('vary')).toContain('Origin')
    })

    it('opens the host API under cors.paths to bearer calls, and nothing else under /api', async () => {
      const response = await preflight('/api/test/whoami', ALLOWED, 'PATCH')
      expect(response.status).toBe(204)
      expect(response.headers.get('access-control-allow-origin')).toBe(ALLOWED)
      expect(response.headers.get('access-control-allow-methods')).toBe('GET, POST, PUT, PATCH, DELETE, OPTIONS')
      expect(response.headers.get('access-control-allow-headers')).toBe('authorization, content-type, accept')
      expect(response.headers.get('access-control-allow-credentials')).toBeNull()
      expect(response.headers.get('vary')).toContain('Origin')

      // A real call gets the headers too, with `www-authenticate` readable for the 401.
      const call = await fetch('/api/test/whoami', { headers: { origin: ALLOWED } })
      expect(call.status).toBe(401)
      expect(call.headers.get('access-control-allow-origin')).toBe(ALLOWED)
      expect(call.headers.get('access-control-expose-headers')).toBe('www-authenticate')

      expect((await preflight('/api/test/whoami', 'https://evil.example.com', 'GET')).headers.get('access-control-allow-origin')).toBeNull()
      // Same-origin calls (no Origin) only get `Vary`.
      const sameOrigin = await fetch('/api/test/whoami')
      expect(sameOrigin.headers.get('access-control-allow-origin')).toBeNull()
      expect(sameOrigin.headers.get('vary')).toContain('Origin')
      // Outside the configured prefixes the API is untouched.
      for (const path of [oauthServerApi.consent, oauthServerApi.me.applications, '/api/testing']) {
        const other = await preflight(path, ALLOWED, 'GET')
        expect(other.headers.get('access-control-allow-origin'), path).toBeNull()
        expect(other.headers.get('vary') ?? '', path).not.toContain('Origin')
      }
    })

    it('does not open up the authorization endpoint or anything else', async () => {
      const authorize = await fetch(`${oidc.authorize}?${authorizeQuery('app_x', pkce().challenge)}`, { headers: { origin: ALLOWED }, redirect: 'manual' })
      expect(authorize.headers.get('access-control-allow-origin')).toBeNull()
      const consent = await preflight(oidc.authorize, ALLOWED)
      expect(consent.headers.get('access-control-allow-origin')).toBeNull()
      const admin = await preflight(oauthServerApi.admin.applications, ALLOWED, 'GET')
      expect(admin.headers.get('access-control-allow-origin')).toBeNull()
    })
  })

  describe('configured clients', () => {
    const CLIENT_ID = 'test-mobile'
    const NATIVE = 'com.example.test:/auth/callback'
    const DEV = 'http://localhost:3001/auth/callback'

    async function signIn(session: Session, redirectUri: string) {
      const { verifier, challenge } = pkce()
      const query = authorizeQuery(CLIENT_ID, challenge, { redirect_uri: redirectUri })
      const decision = await ok(await json(session.cookie, 'POST', oidc.authorize, { ...Object.fromEntries(query), approved: true }))
      const code = new URL(decision.redirectUrl).searchParams.get('code')!
      return form(oidc.token, { client_id: CLIENT_ID, grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier })
    }

    it('signs in with the fixed client id without anyone creating it (PKCE, no secret)', async () => {
      const member = await user('Mobile')
      const tokens = await ok(await signIn(member, NATIVE))
      expect(tokens).toMatchObject({ token_type: 'Bearer' })
      expect(tokens.refresh_token).toBeTypeOf('string')
      expect(decodeJwt(tokens.access_token)).toMatchObject({ client_id: CLIENT_ID, sub: String(member.id) })

      // The fixture runs in dev, so the dev redirect URI is accepted as well.
      expect((await signIn(member, DEV)).status).toBe(200)
      const { challenge } = pkce()
      const other = await json(member.cookie, 'POST', oidc.authorize, { ...Object.fromEntries(authorizeQuery(CLIENT_ID, challenge, { redirect_uri: 'com.example.test:/other' })), approved: true })
      expect(other.status).toBe(400)
      // Its web origin is a CORS origin.
      const preflight = await fetch(oidc.token, { method: 'OPTIONS', headers: { 'origin': 'http://localhost:3001', 'access-control-request-method': 'POST' } })
      expect(preflight.headers.get('access-control-allow-origin')).toBe('http://localhost:3001')
    })

    it('lists it as managed, public, with the configured fields', async () => {
      staff ??= await user('Staff', 'staff.test')
      const api = apiClient({ cookie: staff.cookie })
      const list = await api.json<Json>('GET', `${oauthServerApi.admin.applications}?q=${CLIENT_ID}`)
      expect(list.items).toEqual([expect.objectContaining({
        id: CLIENT_ID,
        name: 'Test mobile',
        clientType: 'public',
        managed: true,
        isActive: true,
        websiteUrl: 'http://localhost:3001',
        redirectUris: [NATIVE, DEV],
        tags: ['mobile'],
      })])
      expect(list.items[0].secretHash).toBeUndefined()
      expect((await createApp()).managed).toBe(false)
    })

    it('refuses edits of config-owned fields and deletion, but can be disabled', async () => {
      staff ??= await user('Staff', 'staff.test')
      const api = apiClient({ cookie: staff.cookie })
      const path = oauthServerApi.admin.application(CLIENT_ID)
      await expectApiError(api.json('PATCH', path, { name: 'Renamed' }), 409, 'managed_by_config')
      await expectApiError(api.json('PATCH', path, { redirectUris: [NATIVE, 'com.evil.app:/cb'] }), 409, 'managed_by_config')
      await expectApiError(api.json('DELETE', path), 409, 'managed_by_config')
      // The admin form sends every field back unchanged: that is fine.
      expect(await api.json<Json>('PATCH', path, { name: 'Test mobile', tags: ['mobile'], priority: 3 })).toMatchObject({ name: 'Test mobile', priority: 3 })

      expect(await api.json<Json>('PATCH', path, { isActive: false })).toMatchObject({ isActive: false, managed: true })
      const member = await user('Mobile')
      const { challenge } = pkce()
      const disabled = await json(member.cookie, 'POST', oidc.authorize, { ...Object.fromEntries(authorizeQuery(CLIENT_ID, challenge, { redirect_uri: NATIVE })), approved: true })
      expect(disabled.status).toBe(400)
      expect(await api.json<Json>('PATCH', path, { isActive: true })).toMatchObject({ isActive: true })
      expect((await signIn(member, NATIVE)).status).toBe(200)
    })

    it('reads the config-owned fields from config, whatever the row holds', async () => {
      staff ??= await user('Staff', 'staff.test')
      // Another deploy (or a dev server on the same database) wrote its own values.
      await ok(await json(undefined, 'POST', '/api/test/tamper-application', {
        id: CLIENT_ID,
        set: { name: 'Tampered', redirectUris: ['com.evil.app:/cb'], allowedRoles: ['nobody'] },
      }))

      const member = await user('Mobile')
      expect((await signIn(member, NATIVE)).status).toBe(200)
      const { challenge } = pkce()
      const evil = await json(member.cookie, 'POST', oidc.authorize, { ...Object.fromEntries(authorizeQuery(CLIENT_ID, challenge, { redirect_uri: 'com.evil.app:/cb' })), approved: true })
      expect(evil.status).toBe(400)

      const api = apiClient({ cookie: staff.cookie })
      expect(await api.json<Json>('GET', oauthServerApi.admin.application(CLIENT_ID))).toMatchObject({ name: 'Test mobile', redirectUris: [NATIVE, DEV], allowedRoles: [] })
      const listed = (await api.json<Json>('GET', `${oauthServerApi.admin.applications}?q=${CLIENT_ID}`)).items[0]
      expect(listed).toMatchObject({ name: 'Test mobile', redirectUris: [NATIVE, DEV] })
      const mine = await ok(await json(member.cookie, 'GET', oauthServerApi.me.applications)) as unknown as Json[]
      expect(mine.find(application => application.id === CLIENT_ID)).toMatchObject({ name: 'Test mobile', loginUrl: 'http://localhost:3001' })
    })

    it('leaves native-only clients out of the user\'s applications list', async () => {
      const member = await user('Mobile')
      const ids = (await ok(await json(member.cookie, 'GET', oauthServerApi.me.applications)) as unknown as Json[]).map(application => application.id)
      expect(ids).toContain(CLIENT_ID)
      expect(ids).not.toContain('test-native')
    })

    it('ignores config for an id that belongs to a confidential application', async () => {
      staff ??= await user('Staff', 'staff.test')
      await ok(await json(undefined, 'POST', '/api/test/tamper-application', { id: 'test-conflict', set: { clientType: 'confidential', name: 'Someone else' } }))
      const api = apiClient({ cookie: staff.cookie })
      const path = oauthServerApi.admin.application('test-conflict')
      expect(await api.json<Json>('GET', path)).toMatchObject({ name: 'Someone else', clientType: 'confidential', managed: false })
      expect(await api.json<Json>('PATCH', path, { name: 'Renamed' })).toMatchObject({ name: 'Renamed', managed: false })
      expect((await api.fetch('DELETE', path)).status).toBe(204)
    })
  })

  describe('key rotation', () => {
    const accessToken = async (kid: string, pem: string, clientId: string, userId: number) => new SignJWT({ scope: 'openid email', client_id: clientId })
      .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt', kid })
      .setIssuer('https://id.example.test')
      .setSubject(String(userId))
      .setAudience(clientId)
      .setExpirationTime('5m')
      .sign(await importPKCS8(pem, 'RS256'))
    const userinfo = (token: string) => fetch(oidc.userinfo, { headers: { authorization: `Bearer ${token}` } })

    it('still accepts tokens signed by the retired key, and rejects unknown keys', async () => {
      const app = await createApp()
      staff ??= await user('Staff', 'staff.test')

      const old = await userinfo(await accessToken('key-0', retired.privateKey, app.clientId, staff.id))
      expect(old.status, await old.clone().text()).toBe(200)
      expect(await old.json()).toMatchObject({ sub: String(staff.id) })

      // Same kid, different key: the signature must not verify against the retired public key.
      const impostor = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } })
      expect((await userinfo(await accessToken('key-0', impostor.privateKey, app.clientId, staff.id))).status).toBe(401)
      expect((await userinfo(await accessToken('key-9', impostor.privateKey, app.clientId, staff.id))).status).toBe(401)
    })

    it('signs new tokens with the current key only', async () => {
      const app = await createApp()
      const { verifier, challenge } = pkce()
      const code = await authorizeCode(staff, app.clientId, challenge)
      const tokens = await (await tokenRequest(app, { grant_type: 'authorization_code', code, redirect_uri: CALLBACK, code_verifier: verifier })).json() as Json
      expect(decodeProtectedHeader(tokens.id_token).kid).toBe('key-1')
      expect(decodeProtectedHeader(tokens.access_token).kid).toBe('key-1')
    })
  })

  describe('user helpers', () => {
    it('leaves unlisted applications out of the user\'s list, but they still sign in', async () => {
      const unlisted = await createApp({ name: 'Unlisted', allowedRoles: [], isListed: false })
      expect(unlisted).toMatchObject({ isListed: false })
      const { challenge } = pkce()
      expect(await authorizeCode(staff, unlisted.clientId, challenge)).toBeTruthy()
      const mine = await ok(await json(staff.cookie, 'GET', oauthServerApi.me.applications)) as unknown as Json[]
      expect(mine.map(application => application.id)).not.toContain(unlisted.id)

      const listed = await ok(await json(staff.cookie, 'PATCH', oauthServerApi.admin.application(unlisted.id), { isListed: true }))
      expect(listed).toMatchObject({ isListed: true })
      const after = await ok(await json(staff.cookie, 'GET', oauthServerApi.me.applications)) as unknown as Json[]
      expect(after.map(application => application.id)).toContain(unlisted.id)
    })

    it('lists the applications a user may sign in to', async () => {
      const staffOnly = await createApp({ name: 'Staff only', allowedRoles: ['staff'], priority: 1 })
      const members = await createApp({ name: 'For members', allowedRoles: ['member'], loginUrl: 'https://app.example.com/start', priority: 9 })
      const everyone = await createApp({ name: 'Everyone', allowedRoles: [] })
      const disabled = await createApp({ name: 'Disabled', allowedRoles: [], isActive: false })

      const idsFor = async (session: Session) => (await ok(await json(session.cookie, 'GET', oauthServerApi.me.applications)) as unknown as Json[]).map(application => application.id)

      const member = await user('Member')
      const memberIds = await idsFor(member)
      expect(memberIds).toContain(members.id)
      expect(memberIds).toContain(everyone.id)
      expect(memberIds).not.toContain(staffOnly.id)
      expect(memberIds).not.toContain(disabled.id)

      const nobody = await user('Nobody', 'nobody.test')
      const nobodyIds = await idsFor(nobody)
      expect(nobodyIds).toContain(everyone.id)
      expect(nobodyIds).not.toContain(members.id)

      const staffList = await ok(await json(staff.cookie, 'GET', oauthServerApi.me.applications)) as unknown as Json[]
      expect(staffList.map(application => application.id)).toEqual(expect.arrayContaining([staffOnly.id, members.id, everyone.id]))
      // Highest priority first; `loginUrl` falls back to the website.
      expect(staffList.findIndex(a => a.id === members.id)).toBeLessThan(staffList.findIndex(a => a.id === staffOnly.id))
      expect(staffList.find(a => a.id === members.id)!.loginUrl).toBe('https://app.example.com/start')
      expect(staffList.find(a => a.id === everyone.id)!.loginUrl).toBe('https://app.example.com')
      expect(staffList[0]!.secretHash).toBeUndefined()

      expect((await json(undefined, 'GET', oauthServerApi.me.applications)).status).toBe(401)
    })
  })

  describe('API access with access tokens', () => {
    async function signIn(app: Json, scope: string) {
      const { verifier, challenge } = pkce()
      const code = await authorizeCode(staff, app.clientId, challenge, { scope })
      return await ok(await tokenRequest(app, { grant_type: 'authorization_code', code, redirect_uri: CALLBACK, code_verifier: verifier })) as Json
    }
    const asBearer = (token: string) => ({ authorization: `Bearer ${token}` })

    it('lets an application call the API as the user, identifying both', async () => {
      const app = await createApp()
      const tokens = await signIn(app, 'openid groups')

      const me = await $fetch<Json>('/api/test/whoami', { headers: asBearer(tokens.access_token) })
      expect(me).toMatchObject({ kind: 'oauth', userId: staff.id, clientId: app.clientId })
      expect(me.scopes).toEqual(['openid', 'groups'])
      expect(me.permissions).toEqual(['groups:read'])
    })

    it('limits the application to the scopes the user granted', async () => {
      const app = await createApp()
      const tokens = await signIn(app, 'openid email')
      const response = await fetch('/api/test/whoami', { headers: asBearer(tokens.access_token) })
      expect(response.status).toBe(403)
      expect((await response.json()).data).toMatchObject({ error: 'insufficient_scope' })
    })

    it('does not accept ID tokens or foreign tokens as credentials', async () => {
      const app = await createApp()
      const tokens = await signIn(app, 'openid groups')
      expect((await fetch('/api/test/whoami', { headers: asBearer(tokens.id_token) })).status).toBe(401)

      const impostor = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } })
      const forged = await new SignJWT({ scope: 'groups', client_id: app.clientId })
        .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt', kid: 'key-1' })
        .setIssuer('https://id.example.test')
        .setSubject(String(staff.id))
        .setAudience(app.clientId)
        .setExpirationTime('5m')
        .sign(await importPKCS8(impostor.privateKey, 'RS256'))
      expect((await fetch('/api/test/whoami', { headers: asBearer(forged) })).status).toBe(401)
    })

    it('keeps session-only routes closed to applications', async () => {
      const app = await createApp()
      const tokens = await signIn(app, 'openid groups')
      const response = await fetch('/api/test/session-only', { headers: asBearer(tokens.access_token) })
      expect(response.status).toBe(403)
      expect((await response.json()).data).toMatchObject({ error: 'session_required' })
      expect((await fetch('/api/test/session-only', { headers: { cookie: staff.cookie } })).status).toBe(200)
    })

    it('stops working the moment the application is disabled or loses access', async () => {
      const app = await createApp()
      const tokens = await signIn(app, 'openid groups')
      const call = () => fetch('/api/test/whoami', { headers: asBearer(tokens.access_token) })
      const admin = (body: unknown) => json(staff.cookie, 'PATCH', oauthServerApi.admin.application(app.id), body)
      expect((await call()).status).toBe(200)

      await ok(await admin({ isActive: false }))
      expect((await call()).status).toBe(401)
      await ok(await admin({ isActive: true }))
      expect((await call()).status).toBe(200)

      // The role requirement changed after the token was issued.
      await ok(await admin({ allowedRoles: ['nobody'] }))
      expect((await call()).status).toBe(401)
    })

    it('rejects a token whose application was deleted', async () => {
      const app = await createApp()
      const tokens = await signIn(app, 'openid groups')
      await ok(await json(staff.cookie, 'DELETE', oauthServerApi.admin.application(app.id)))
      expect((await fetch('/api/test/whoami', { headers: asBearer(tokens.access_token) })).status).toBe(401)
    })

    it('never falls back to the session behind an invalid token', async () => {
      const response = await fetch('/api/test/whoami', { headers: { cookie: staff.cookie, authorization: 'Bearer aaa.bbb.ccc' } })
      expect(response.status).toBe(401)
    })
  })

  describe('session lifetimes per application', () => {
    const DAY = 60 * 60 * 24
    /** `refresh_token_expires_in` is whole seconds, counted a moment after the token was stored. */
    const expectLifetime = (tokens: Json, seconds: number) => {
      expect(tokens.refresh_token_expires_in).toBeLessThanOrEqual(seconds)
      expect(tokens.refresh_token_expires_in).toBeGreaterThan(seconds - 60)
    }
    let member: Session
    const memberApp = (overrides: Json = {}) => createApp({ allowedRoles: [], ...overrides })

    async function signIn(app: Json) {
      member ??= await user('Lifetime')
      const { verifier, challenge } = pkce()
      const code = await authorizeCode(member, app.clientId, challenge)
      return ok(await tokenRequest(app, { grant_type: 'authorization_code', code, redirect_uri: CALLBACK, code_verifier: verifier }))
    }
    const refresh = (app: Json, token: string) => tokenRequest(app, { grant_type: 'refresh_token', refresh_token: token })
    /** Pretends the member signed in to the application `seconds` ago (test route). */
    const ageSignIn = async (app: Json, seconds: number) => ok(await json(undefined, 'POST', '/api/test/age-sign-in', { userId: member.id, applicationId: app.clientId, seconds }))

    it('gives an application without its own policy the global default: 30 days idle', async () => {
      const app = await memberApp()
      expect(app).toMatchObject({ refreshIdleTtl: null, refreshMaxAge: null, kind: 'confidential' })
      expectLifetime(await signIn(app), 30 * DAY)
    })

    it('uses the application\'s own session length, and a changed one from the next refresh on', async () => {
      const app = await memberApp({ refreshIdleTtl: DAY })
      expect(app.refreshIdleTtl).toBe(DAY)
      const first = await signIn(app)
      expectLifetime(first, DAY)

      await ok(await json(staff.cookie, 'PATCH', oauthServerApi.admin.application(app.id), { refreshIdleTtl: 90 * DAY }))
      const second = await ok(await refresh(app, first.refresh_token))
      expectLifetime(second, 90 * DAY)
      // Back to the default.
      await ok(await json(staff.cookie, 'PATCH', oauthServerApi.admin.application(app.id), { refreshIdleTtl: null }))
      expectLifetime(await ok(await refresh(app, second.refresh_token)), 30 * DAY)
    })

    it('caps a sliding window at authTime + maxAge, and refuses a sign-in past it even right after a rotation', async () => {
      const app = await memberApp({ refreshIdleTtl: 30 * DAY, refreshMaxAge: 7 * DAY })
      const first = await signIn(app)
      expectLifetime(first, 7 * DAY)

      // Signed in six days ago: a refresh now only reaches the end of day seven.
      await ageSignIn(app, 6 * DAY)
      const second = await ok(await refresh(app, first.refresh_token))
      expectLifetime(second, DAY)

      // Eight days ago: the token was rotated a moment ago and is not expired, but the sign-in is.
      await ageSignIn(app, 8 * DAY)
      const refused = await refresh(app, second.refresh_token)
      expect(refused.status).toBe(400)
      expect(await refused.json()).toMatchObject({ error: 'invalid_grant' })
    })

    it('validates session lengths: at most two years', async () => {
      const post = (body: Json) => json(staff.cookie, 'POST', oauthServerApi.admin.applications, { name: 'x', websiteUrl: 'https://app.example.com', ...body })
      expect((await post({ refreshIdleTtl: 731 * DAY })).status).toBe(400)
      expect((await post({ refreshMaxAge: 0 })).status).toBe(400)
      expect((await post({ refreshIdleTtl: 1.5 })).status).toBe(400)
      expect((await post({ refreshIdleTtl: 730 * DAY })).status).toBe(201)
    })

    it('tells browser and native public clients apart for the admin form', async () => {
      expect((await memberApp({ clientType: 'public', websiteUrl: null, redirectUris: ['com.example.kind:/cb'] })).kind).toBe('native')
      expect((await memberApp({ clientType: 'public' })).kind).toBe('browser')
    })

    it('takes a configured client\'s refreshToken from config, which staff cannot change', async () => {
      const configured = await ok(await json(staff.cookie, 'GET', oauthServerApi.admin.application('test-mobile')))
      expect(configured).toMatchObject({ managed: true, kind: 'native', refreshIdleTtl: 180 * DAY, refreshMaxAge: 365 * DAY })
      await expectApiError(apiClient({ cookie: staff.cookie }).json('PATCH', oauthServerApi.admin.application('test-mobile'), { refreshIdleTtl: DAY }), 409, 'managed_by_config')
      // Sending the configured value back (the slideover sends every field) is fine.
      await ok(await json(staff.cookie, 'PATCH', oauthServerApi.admin.application('test-mobile'), { refreshIdleTtl: 180 * DAY, refreshMaxAge: 365 * DAY }))

      member ??= await user('Lifetime')
      const { verifier, challenge } = pkce()
      const redirectUri = 'com.example.test:/auth/callback'
      const query = authorizeQuery('test-mobile', challenge, { redirect_uri: redirectUri })
      const decision = await ok(await json(member.cookie, 'POST', oidc.authorize, { ...Object.fromEntries(query), approved: true }))
      const code = new URL(decision.redirectUrl).searchParams.get('code')!
      const tokens = await ok(await form(oidc.token, { client_id: 'test-mobile', grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier }))
      expectLifetime(tokens, 180 * DAY)
    })
  })

  describe('signed-in apps (the user\'s own sessions)', () => {
    async function signIn(session: Session, app: Json) {
      const { verifier, challenge } = pkce()
      const code = await authorizeCode(session, app.clientId, challenge)
      return ok(await tokenRequest(app, { grant_type: 'authorization_code', code, redirect_uri: CALLBACK, code_verifier: verifier }))
    }
    const refresh = (app: Json, token: string) => tokenRequest(app, { grant_type: 'refresh_token', refresh_token: token })
    const revokedFor = async (userId: number) => (await $fetch<Json[]>('/api/test/revoked')).filter(entry => entry.userId === userId)

    it('lists only the caller\'s live sign-ins, one entry per application', async () => {
      const owner = await user('Owner')
      const other = await user('Other')
      const first = await createApp({ allowedRoles: [], icon: 'i-lucide-receipt' })
      const second = await createApp({ allowedRoles: [] })
      const tokens = await signIn(owner, first)
      // Signing in again (another device, or the app lost its token) is a second sign-in of the same application.
      await signIn(owner, first)
      await signIn(owner, second)
      await signIn(other, first)
      // A refresh keeps the sign-in (same family): it is not counted again.
      await ok(await refresh(first, tokens.refresh_token))

      const sessions = await ok(await json(owner.cookie, 'GET', oauthServerApi.me.sessions)) as unknown as Json[]
      // Newest activity first, but SQLite keeps whole seconds, so the order of two sign-ins in one second is open.
      expect(sessions.map(s => s.application.id).sort()).toEqual([first.id, second.id].sort())
      expect(sessions.find(s => s.application.id === first.id)).toMatchObject({ id: first.id, sessions: 2, application: { name: first.name, icon: 'i-lucide-receipt' } })
      expect(sessions.find(s => s.application.id === second.id)).toMatchObject({ id: second.id, sessions: 1 })
      for (const session of sessions) {
        expect(Date.parse(session.lastActiveAt)).toBeGreaterThanOrEqual(Date.parse(session.signedInAt))
        expect(Date.parse(session.expiresAt)).toBeGreaterThan(Date.now())
      }
      const others = await ok(await json(other.cookie, 'GET', oauthServerApi.me.sessions)) as unknown as Json[]
      expect(others.map(s => s.application.id)).toEqual([first.id])
    })

    it('is for the browser session only: anonymous 401, an access token cannot see or end sessions', async () => {
      expect((await json(undefined, 'GET', oauthServerApi.me.sessions)).status).toBe(401)
      const owner = await user('Bearer')
      const app = await createApp({ allowedRoles: [] })
      const tokens = await signIn(owner, app)
      const bearer = { authorization: `Bearer ${tokens.access_token}` }
      expect((await fetch(oauthServerApi.me.sessions, { headers: bearer })).status).toBe(403)
      expect((await fetch(oauthServerApi.me.sessions, { method: 'DELETE', headers: bearer })).status).toBe(403)
    })

    it('signs out of one app on every device, which fires oauth:token:revoked, and never of someone else\'s', async () => {
      const owner = await user('One')
      const other = await user('Two')
      const app = await createApp({ allowedRoles: [] })
      const keep = await createApp({ allowedRoles: [] })
      const ended = await signIn(owner, app)
      const alsoEnded = await signIn(owner, app)
      const theirs = await signIn(other, app)
      const kept = await signIn(owner, keep)
      const [session] = (await ok(await json(owner.cookie, 'GET', oauthServerApi.me.sessions)) as unknown as Json[]).filter(s => s.application.id === app.id)

      // The id is the application's: another user only ever signs themself out, and of an application they are not
      // signed in to there is nothing to end (404, as for an unknown id).
      await expectApiError(apiClient({ cookie: other.cookie }).json('DELETE', oauthServerApi.me.session(keep.id)), 404)
      expect((await refresh(app, ended.refresh_token)).status).toBe(200)
      const current = await ok(await json(owner.cookie, 'GET', oauthServerApi.me.sessions)) as unknown as Json[]
      const live = current.find(s => s.application.id === app.id)!
      expect(live.id).toBe(session!.id)

      expect((await json(owner.cookie, 'DELETE', oauthServerApi.me.session(session!.id))).status).toBe(204)
      expect(await revokedFor(owner.id)).toContainEqual({ applicationId: app.id, userId: owner.id, reason: 'signed_out' })
      const remaining = await ok(await json(owner.cookie, 'GET', oauthServerApi.me.sessions)) as unknown as Json[]
      expect(remaining.map(s => s.application.id)).toEqual([keep.id])
      expect((await refresh(app, alsoEnded.refresh_token)).status).toBe(400)
      expect((await refresh(app, theirs.refresh_token)).status).toBe(200)
      expect((await refresh(keep, kept.refresh_token)).status).toBe(200)
      await expectApiError(apiClient({ cookie: owner.cookie }).json('DELETE', oauthServerApi.me.session(session!.id)), 404)
    })

    it('signs out of every app at once', async () => {
      const owner = await user('All')
      const other = await user('Bystander')
      const a = await createApp({ allowedRoles: [] })
      const b = await createApp({ allowedRoles: [] })
      const ta = await signIn(owner, a)
      const tb = await signIn(owner, b)
      const theirs = await signIn(other, a)

      expect((await json(owner.cookie, 'DELETE', oauthServerApi.me.sessions)).status).toBe(204)
      expect(await ok(await json(owner.cookie, 'GET', oauthServerApi.me.sessions))).toEqual([])
      expect((await refresh(a, ta.refresh_token)).status).toBe(400)
      expect((await refresh(b, tb.refresh_token)).status).toBe(400)
      expect((await refresh(a, theirs.refresh_token)).status).toBe(200)
      const revoked = await revokedFor(owner.id)
      expect(revoked).toContainEqual({ applicationId: a.id, userId: owner.id, reason: 'signed_out' })
      expect(revoked).toContainEqual({ applicationId: b.id, userId: owner.id, reason: 'signed_out' })
    })

    it('ends every sign-in of a user whose password or email changes, and nobody else\'s', async () => {
      const owner = await user('Changer')
      const other = await user('Unaffected')
      const app = await createApp({ allowedRoles: [] })
      const mine = await signIn(owner, app)
      const theirs = await signIn(other, app)

      const changed = await json(owner.cookie, 'PUT', usersApi.me.password, { currentPassword: 'supersecret123', newPassword: 'evenmoresecret456', confirmNewPassword: 'evenmoresecret456' })
      await ok(changed.clone())
      // The change ends the user's other cookie sessions too and re-issues the one that made it.
      owner.cookie = changed.headers.get('set-cookie')!
      expect((await refresh(app, mine.refresh_token)).status).toBe(400)
      expect(await revokedFor(owner.id)).toContainEqual({ applicationId: app.id, userId: owner.id, reason: 'credentials_changed' })
      const kept = await ok(await refresh(app, theirs.refresh_token))

      // An email change does the same (the fixture changes it without a confirmation link).
      const again = await signIn(owner, app)
      await ok(await json(owner.cookie, 'PUT', usersApi.me.email, { email: `changed${++counter}@member.test` }))
      expect((await refresh(app, again.refresh_token)).status).toBe(400)
      expect((await refresh(app, kept.refresh_token)).status).toBe(200)
    })
  })

  describe('access control: role caps, database scopes, introspection', () => {
    async function signIn(app: Json, session: Session, scope: string) {
      const { verifier, challenge } = pkce()
      const query = authorizeQuery(app.clientId, challenge, { scope })
      const consent = await ok(await json(session.cookie, 'GET', `${oauthServerApi.consent}?${query}`))
      const code = await authorizeCode(session, app.clientId, challenge, { scope })
      const tokens = await ok(await tokenRequest(app, { grant_type: 'authorization_code', code, redirect_uri: CALLBACK, code_verifier: verifier }))
      return { consent, tokens }
    }
    const refresh = (app: Json, token: string) => tokenRequest(app, { grant_type: 'refresh_token', refresh_token: token })
    const admin = () => apiClient({ cookie: staff.cookie })

    it('caps what a role may grant with roleScopes, beyond what the user may do', async () => {
      const app = await createApp({ allowedRoles: [] })
      staff ??= await user('Staff', 'staff.test')
      const member = await user('Capped')
      // Every user holds `notes:read`, but only staff may hand it to an application.
      const capped = await signIn(app, member, 'openid notes:read')
      expect(capped.consent.scope).toEqual(['openid'])
      expect(capped.consent.unavailable).toEqual([{ name: 'notes:read', label: 'Read your notes' }])
      expect(capped.tokens.scope).toBe('openid')

      const allowed = await signIn(app, staff, 'openid notes:read')
      expect(allowed.tokens.scope).toBe('openid notes:read')
      expect(decodeJwt(allowed.tokens.access_token).permissions).toEqual(['notes:read'])
      // A wildcard is only for clients that allow them, even for staff.
      const wildcard = await signIn(app, staff, 'openid inventory:*')
      expect(wildcard.consent.unavailable.map((scope: Json) => scope.name)).toEqual(['inventory:*'])
      const wide = await createApp({ allowedRoles: [], wildcardScopes: true })
      expect(wide.wildcardScopes).toBe(true)
      const both = await signIn(wide, staff, 'openid inventory:*')
      expect(both.tokens.scope).toBe('openid inventory:*')
      // Never the session-only or the sensitive one: `*` and `resource:*` do not cover them.
      expect(decodeJwt(both.tokens.access_token).permissions).toEqual(['inventory:read', 'inventory:write'])
    })

    it('manages database scopes: staff only, validated, config scopes read-only, version bumps when they grow', async () => {
      staff ??= await user('Staff', 'staff.test')
      const member = await user('Member')
      expect((await json(undefined, 'GET', oauthServerApi.admin.scopes)).status).toBe(401)
      await expectApiError(apiClient({ cookie: member.cookie }).json('GET', oauthServerApi.admin.scopes), 403, 'forbidden')
      await expectApiError(apiClient({ cookie: member.cookie }).json('POST', oauthServerApi.admin.scopes, { name: 'x', permissions: ['inventory:read'] }), 403, 'forbidden')

      const list = await admin().json<Json[]>('GET', oauthServerApi.admin.scopes)
      expect(list.find(scope => scope.name === 'groups')).toMatchObject({ managed: true, permissions: ['groups:read'] })

      const name = `stock${++counter}`
      const created = await admin().json<Json>('POST', oauthServerApi.admin.scopes, { name, label: 'Stock', permissions: ['inventory:read'] })
      expect(created).toMatchObject({ name, label: 'Stock', permissions: ['inventory:read'], version: 1, isActive: true, managed: false })
      await expectApiError(admin().json('POST', oauthServerApi.admin.scopes, { name, permissions: ['inventory:read'] }), 409)
      await expectApiError(admin().json('POST', oauthServerApi.admin.scopes, { name: 'groups', permissions: ['inventory:read'] }), 409, 'managed_by_config')
      for (const permissions of [['inventory:pii'], ['inventory:manage'], ['nope:read'], []]) {
        expect((await json(staff.cookie, 'POST', oauthServerApi.admin.scopes, { name: `bad${++counter}`, permissions })).status, permissions.join()).toBe(400)
      }
      // Wildcards would widen silently with every deploy that registers a permission, without a version bump.
      for (const permissions of [['*'], ['inventory:read', 'inventory:*']]) {
        await expectApiError(admin().json('POST', oauthServerApi.admin.scopes, { name: `wild${++counter}`, permissions }), 400, 'validation_failed')
      }
      expect((await json(staff.cookie, 'POST', oauthServerApi.admin.scopes, { name: 'Bad Name', permissions: ['inventory:read'] })).status).toBe(400)
      expect((await json(staff.cookie, 'POST', oauthServerApi.admin.scopes, { name: 'inventory:read', permissions: ['inventory:read'] })).status).toBe(400)

      expect(await admin().json<Json>('PATCH', oauthServerApi.admin.scope(name), { label: 'Stock levels' })).toMatchObject({ label: 'Stock levels', version: 1 })
      // The service groups it on the consent screen; it changes no permissions, so no new consent.
      expect(created.service).toBeNull()
      expect(await admin().json<Json>('PATCH', oauthServerApi.admin.scope(name), { service: 'Inventory' })).toMatchObject({ service: 'Inventory', version: 1 })
      expect(await admin().json<Json>('PATCH', oauthServerApi.admin.scope(name), { service: '' })).toMatchObject({ service: null })
      await admin().json('PATCH', oauthServerApi.admin.scope(name), { service: 'Inventory' })
      expect(await admin().json<Json>('PATCH', oauthServerApi.admin.scope(name), { permissions: ['inventory:read', 'inventory:write'] })).toMatchObject({ version: 2 })
      // Shrinking needs no new consent.
      expect(await admin().json<Json>('PATCH', oauthServerApi.admin.scope(name), { permissions: ['inventory:write'] })).toMatchObject({ version: 2 })
      await expectApiError(admin().json('PATCH', oauthServerApi.admin.scope(name), { permissions: ['inventory:pii'] }), 400)
      await expectApiError(admin().json('PATCH', oauthServerApi.admin.scope(name), { permissions: ['inventory:*'] }), 400, 'validation_failed')
      await expectApiError(admin().json('PATCH', oauthServerApi.admin.scope('groups'), { label: 'x' }), 409, 'managed_by_config')
      await expectApiError(admin().json('DELETE', oauthServerApi.admin.scope('groups')), 409, 'managed_by_config')
      expect(await admin().json<Json>('GET', oauthServerApi.admin.scope(name))).toMatchObject({ name, service: 'Inventory', permissions: ['inventory:write'] })
      expect((await $fetch<Json>(oidc.configuration)).scopes_supported).toContain(name)

      expect((await json(staff.cookie, 'DELETE', oauthServerApi.admin.scope(name))).status).toBe(204)
      await expectApiError(admin().json('GET', oauthServerApi.admin.scope(name)), 404, 'not_found')
      expect((await $fetch<Json>(oidc.configuration)).scopes_supported).not.toContain(name)
    })

    it('lists the permissions a scope may carry: staff only, never sensitive or session-only ones', async () => {
      staff ??= await user('Staff', 'staff.test')
      const member = await user('Member')
      expect((await json(undefined, 'GET', oauthServerApi.admin.permissions)).status).toBe(401)
      await expectApiError(apiClient({ cookie: member.cookie }).json('GET', oauthServerApi.admin.permissions), 403, 'forbidden')

      const options = await admin().json<Json[]>('GET', oauthServerApi.admin.permissions)
      const names = options.map(option => option.name)
      expect(options.find(option => option.name === 'notes:read')).toMatchObject({ label: 'Read your notes', group: 'notes' })
      expect(names).toEqual(expect.arrayContaining(['inventory:read', 'inventory:write', 'vouchers:read']))
      expect(names).not.toContain('inventory:manage')
      expect(names).not.toContain('inventory:pii')
      expect(names).not.toContain('oauth:manage')
      expect(names.some(name => name.endsWith(':*'))).toBe(false)
      // Sorted by group, then name.
      expect(names).toEqual([...options].sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name)).map(option => option.name))
      // Everything offered can be saved.
      const created = await admin().json<Json>('POST', oauthServerApi.admin.scopes, { name: `picked${++counter}`, permissions: ['inventory:read', 'notes:read'] })
      expect(created.permissions).toEqual(['inventory:read', 'notes:read'])
    })

    it('grants database scopes like any other, asks again when one grew, and drops a removed one silently at refresh', async () => {
      const app = await createApp({ allowedRoles: [] })
      staff ??= await user('Staff', 'staff.test')
      const member = await user('Member')
      const name = `shelf${++counter}`
      await admin().json('POST', oauthServerApi.admin.scopes, { name, label: 'Your shelf', permissions: ['inventory:read'] })

      const first = await signIn(app, staff, `openid ${name}`)
      expect(first.consent.scopes).toContainEqual({ name, label: 'Your shelf' })
      expect(first.tokens.scope).toBe(`openid ${name}`)
      expect(decodeJwt(first.tokens.access_token).permissions).toEqual(['inventory:read'])
      expect((await signIn(app, member, `openid ${name}`)).consent.unavailable.map((scope: Json) => scope.name)).toEqual([name])

      // The scope grows: the sign-in keeps working, without the scope, until the user consents again.
      await admin().json('PATCH', oauthServerApi.admin.scope(name), { permissions: ['inventory:read', 'inventory:write'] })
      const refreshed = await ok(await refresh(app, first.tokens.refresh_token))
      expect(refreshed.scope).toBe('openid')
      expect(decodeJwt(refreshed.access_token).permissions).toEqual([])
      const again = await signIn(app, staff, `openid ${name}`)
      expect(again.tokens.scope).toBe(`openid ${name}`)
      expect(decodeJwt(again.tokens.access_token).permissions).toEqual(['inventory:read', 'inventory:write'])
      expect((await ok(await refresh(app, again.tokens.refresh_token))).scope).toBe(`openid ${name}`)

      // Disabled: unknown to new requests (`invalid_scope`), silently gone at refresh, never an error there.
      const later = await signIn(app, staff, `openid ${name}`)
      await admin().json('PATCH', oauthServerApi.admin.scope(name), { isActive: false })
      const after = await ok(await refresh(app, later.tokens.refresh_token))
      expect(after.scope).toBe('openid')
      const query = authorizeQuery(app.clientId, pkce().challenge, { scope: `openid ${name}` })
      const entry = await fetch(`${oidc.authorize}?${query}`, { headers: { cookie: staff.cookie }, redirect: 'manual' })
      expect(new URL(entry.headers.get('location')!).searchParams.get('error')).toBe('invalid_scope')
    })

    it('never resets a deleted scope\'s version: recreating the name asks for consent again', async () => {
      const app = await createApp({ allowedRoles: [] })
      staff ??= await user('Staff', 'staff.test')
      const name = `bin${++counter}`
      await admin().json('POST', oauthServerApi.admin.scopes, { name, permissions: ['inventory:read'] })
      const first = await signIn(app, staff, `openid ${name}`)
      expect(decodeJwt(first.tokens.access_token).permissions).toEqual(['inventory:read'])

      // Deleted: gone from the admin list and discovery, a tombstone keeps the name's version.
      expect((await json(staff.cookie, 'DELETE', oauthServerApi.admin.scope(name))).status).toBe(204)
      expect((await admin().json<Json[]>('GET', oauthServerApi.admin.scopes)).map(scope => scope.name)).not.toContain(name)
      await expectApiError(admin().json('PATCH', oauthServerApi.admin.scope(name), { label: 'x' }), 404, 'not_found')
      await expectApiError(admin().json('DELETE', oauthServerApi.admin.scope(name)), 404, 'not_found')

      // Recreated, wider: the next version, so the old consent does not carry over at refresh.
      const recreated = await admin().json<Json>('POST', oauthServerApi.admin.scopes, { name, permissions: ['inventory:read', 'inventory:write'] })
      expect(recreated).toMatchObject({ name, version: 2, isActive: true, permissions: ['inventory:read', 'inventory:write'] })
      await expectApiError(admin().json('POST', oauthServerApi.admin.scopes, { name, permissions: ['inventory:read'] }), 409)
      const refreshed = await ok(await refresh(app, first.tokens.refresh_token))
      expect(refreshed.scope).toBe('openid')
      expect(decodeJwt(refreshed.access_token).permissions).toEqual([])
      const again = await signIn(app, staff, `openid ${name}`)
      expect(decodeJwt(again.tokens.access_token).permissions).toEqual(['inventory:read', 'inventory:write'])
      expect((await ok(await refresh(app, again.tokens.refresh_token))).scope).toBe(`openid ${name}`)
    })

    it('introspects access tokens for the client they were issued to only (RFC 7662), with live permissions', async () => {
      const app = await createApp()
      const other = await createApp()
      const { tokens } = await signIn(app, staff, 'openid inventory:read')
      const introspect = (client: Json, body: Record<string, string>) => form(oidc.introspect, body, { authorization: basic(client.clientId, client.clientSecret) })

      const active = await ok(await introspect(app, { token: tokens.access_token }))
      expect(active).toMatchObject({
        active: true,
        scope: 'openid inventory:read',
        client_id: app.clientId,
        sub: String(staff.id),
        token_type: 'Bearer',
        permissions: ['inventory:read'],
      })
      expect(active.exp).toBeTypeOf('number')

      // Another client learns nothing, nor does anyone about garbage or a refresh token.
      expect(await ok(await introspect(other, { token: tokens.access_token }))).toEqual({ active: false })
      expect(await ok(await introspect(app, { token: 'garbage' }))).toEqual({ active: false })
      expect(await ok(await introspect(app, { token: tokens.refresh_token }))).toEqual({ active: false })
      expect((await introspect({ ...app, clientSecret: 'wrong' }, { token: tokens.access_token })).status).toBe(401)
      expect((await introspect(app, {})).status).toBe(400)

      // Live: the application disabled, the token is no longer active.
      await ok(await json(staff.cookie, 'PATCH', oauthServerApi.admin.application(app.id), { isActive: false }))
      expect(await ok(await introspect(app, { token: tokens.access_token }))).toEqual({ active: false })
    })
  })

  describe('MCP tools', () => {
    it('only exposes my-oauth-applications to signed-in users, and never client secrets', async () => {
      const user = await registerUser('Ada', 'mcp-ada@example.com')
      const mcpNames = (await mcpRpc(user.cookie, 'tools/list')).result?.tools.map((tool: { name: string }) => tool.name)
      expect(mcpNames).toEqual(['my-oauth-applications'])

      const result = await mcpRpc(user.cookie, 'tools/call', { name: 'my-oauth-applications', arguments: {} })
      expect(result.result?.isError, JSON.stringify(result)).toBeFalsy()
      expect(JSON.stringify(result)).not.toMatch(/secret|redirectUris/i)
    })

    // `@frigear-nu/mcp` with this server installed: `/mcp` is a protected resource (RFC 9728) that challenges with 401.
    const PRM_URL = 'https://id.example.test/.well-known/oauth-protected-resource/mcp'
    const post = (headers: Record<string, string> = {}) => fetch('/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'accept': 'application/json, text/event-stream', ...headers },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    })

    it('serves the protected resource metadata where clients look for it, also over the toolkit\'s 404s', async () => {
      for (const path of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp', '/mcp/.well-known/oauth-protected-resource']) {
        const response = await fetch(path)
        expect(response.status, path).toBe(200)
        expect(response.headers.get('access-control-allow-origin')).toBe('*')
        expect(await response.json()).toEqual({
          resource: 'https://id.example.test/mcp',
          authorization_servers: ['https://id.example.test'],
          scopes_supported: ['oauth:read'],
          bearer_methods_supported: ['header'],
        })
        expect((await fetch(path, { method: 'HEAD' })).status, path).toBe(200)
        expect((await fetch(path, { method: 'OPTIONS', headers: { origin: 'https://claude.ai' } })).status, path).toBe(204)
      }
      // The toolkit's route-prefixed authorization server copies point at the real document.
      for (const name of ['oauth-authorization-server', 'openid-configuration']) {
        const redirect = await fetch(`/mcp/.well-known/${name}`, { redirect: 'manual' })
        expect(redirect.status).toBe(307)
        expect(redirect.headers.get('location')).toBe(`/.well-known/${name}`)
      }
    })

    it('challenges a caller without credentials, and a refused token with invalid_token', async () => {
      const anonymous = await post()
      expect(anonymous.status).toBe(401)
      expect(anonymous.headers.get('www-authenticate')).toBe(`Bearer resource_metadata="${PRM_URL}", scope="oauth:read"`)
      expect(await anonymous.json()).toMatchObject({ jsonrpc: '2.0', error: { code: -32001 } })

      for (const token of ['fnu_notarealtoken', 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl']) {
        const refused = await post({ authorization: `Bearer ${token}` })
        expect(refused.status, token).toBe(401)
        expect(refused.headers.get('www-authenticate')).toMatch(/^Bearer error="invalid_token", .*resource_metadata="https:\/\/id\.example\.test\/\.well-known\/oauth-protected-resource\/mcp"/)
      }

      // Preflights and the badge are not challenged.
      expect((await fetch('/mcp', { method: 'OPTIONS', headers: { 'origin': 'https://claude.ai', 'access-control-request-method': 'POST' } })).status).not.toBe(401)
      expect((await fetch('/mcp/badge.svg')).status).not.toBe(401)
    })

    it('still takes a personal API token on /mcp', async () => {
      const ada = await registerUser('Ada', 'mcp-token-ada@example.com')
      const created = await fetch(authApi.me.tokens, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cookie': ada.cookie },
        body: JSON.stringify({ name: 'MCP', scopes: ['oauth:read'] }),
      })
      expect(created.status, await created.clone().text()).toBe(201)
      const { token } = await created.json() as { token: string }
      expect(token).toMatch(/^fnu_/)
      const tools = await mcpRpc(undefined, 'tools/list', {}, { authorization: `Bearer ${token}` })
      expect(tools.result?.tools.map((tool: Json) => tool.name)).toEqual(['my-oauth-applications'])
    })
  })

  // Remote MCP clients (Claude, ChatGPT, VS Code, Cursor): Client ID Metadata Documents, RFC 7591 registration, RFC 8707
  // resources and RFC 9207 `iss`. Last in the suite: it uses up the registration limit.
  describe('dynamic clients (CIMD, DCR) and resources', () => {
    const ISSUER = 'https://id.example.test'
    const MCP = `${ISSUER}/mcp`
    const CLAUDE = 'https://claude.ai/api/mcp/auth_callback'
    const CIMD = 'https://cimd.example.test/client.json'
    const register = (body: unknown, contentType = 'application/json') => fetch(oidc.register, {
      method: 'POST',
      headers: { 'content-type': contentType },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
    const registerOk = async (body: Json) => {
      const response = await register(body)
      expect(response.status, await response.clone().text()).toBe(201)
      return response.json() as Promise<Json>
    }
    const adminList = async (source: string) => (await ok(await json(staff.cookie, 'GET', `${oauthServerApi.admin.applications}?source=${source}&pageSize=100`))).items as Json[]

    /** GET authorize (signed in) → consent data → approval; returns the redirect URL and the consent data. */
    async function consentFlow(session: Session, clientId: string, challenge: string, extra: Record<string, string>, scopes?: string[]) {
      const query = authorizeQuery(clientId, challenge, extra)
      const entry = await fetch(`${oidc.authorize}?${query}`, { headers: { cookie: session.cookie }, redirect: 'manual' })
      expect(entry.status, await entry.clone().text()).toBe(302)
      expect(entry.headers.get('location')).toBe(`/authorize?${query}`)
      const consent = await ok(await fetch(`${oauthServerApi.consent}?${query}`, { headers: { cookie: session.cookie } }))
      const decision = await ok(await json(session.cookie, 'POST', oidc.authorize, { ...Object.fromEntries(query), approved: true, ...(scopes ? { scopes } : {}) }))
      return { consent, redirect: new URL(decision.redirectUrl) }
    }

    let flowClient: Json
    let flowUser: Session
    let cimdUser: Session

    it('announces registration, metadata documents and iss, also where the MCP toolkit answers 404', async () => {
      for (const path of [oidc.configuration, oidc.authorizationServer, `${oidc.authorizationServer}/mcp`, `${oidc.configuration}/mcp`]) {
        const response = await fetch(path)
        expect(response.status, path).toBe(200)
        const metadata = await response.json() as Json
        expect(metadata).toMatchObject({
          issuer: ISSUER,
          registration_endpoint: `${ISSUER}/oauth/register`,
          client_id_metadata_document_supported: true,
          authorization_response_iss_parameter_supported: true,
          code_challenge_methods_supported: ['S256'],
        })
        expect(metadata.token_endpoint_auth_methods_supported).toContain('none')
      }
    })

    it('registers a public client once per metadata (DCR)', async () => {
      const first = await registerOk({ client_name: 'Claude', redirect_uris: [CLAUDE], token_endpoint_auth_method: 'client_secret_basic', grant_types: ['client_credentials'] })
      expect(first).toMatchObject({
        client_name: 'Claude',
        redirect_uris: [CLAUDE],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      })
      expect(first.client_id).toMatch(/^dcr_/)
      expect(first.client_secret).toBeUndefined()
      // The same metadata (padding and duplicates aside) is the same client, with its first registration time.
      const again = await registerOk({ client_name: ' Claude ', redirect_uris: [CLAUDE, CLAUDE] })
      expect(again.client_id).toBe(first.client_id)
      expect(again.client_id_issued_at).toBe(first.client_id_issued_at)
      const other = await registerOk({ client_name: 'Claude', redirect_uris: [CLAUDE, 'http://localhost/callback'] })
      expect(other.client_id).not.toBe(first.client_id)
      flowClient = first
    })

    it('refuses redirect URIs off the allowlist and registrations that are not JSON', async () => {
      const refused = await register({ client_name: 'Evil', redirect_uris: ['https://evil.example.com/callback'] })
      expect(refused.status).toBe(400)
      expect(await refused.json()).toMatchObject({ error: 'invalid_redirect_uri' })
      const formBody = await register('redirect_uris=https%3A%2F%2Fclaude.ai%2Fcb', 'application/x-www-form-urlencoded')
      expect(formBody.status).toBe(400)
      expect(await formBody.json()).toMatchObject({ error: 'invalid_client_metadata' })
    })

    it('runs the code flow for a resource: aud is the resource, iss in the redirect, scopes the user kept', async () => {
      flowUser = await user('Mcp')
      const { verifier, challenge } = pkce()
      const extra = { redirect_uri: CLAUDE, scope: 'openid profile oauth:read', resource: MCP }
      const { consent, redirect } = await consentFlow(flowUser, flowClient.client_id, challenge, extra, ['openid', 'oauth:read'])
      expect(consent.dynamic).toEqual({ source: 'dcr', redirectHost: 'claude.ai', loopbackOnly: false, metadataUrl: null })
      expect(consent.application.name).toBe('Claude')
      expect(`${redirect.origin}${redirect.pathname}`).toBe(CLAUDE)
      expect(redirect.searchParams.get('iss')).toBe(ISSUER)
      const code = redirect.searchParams.get('code')!

      const tokens = await ok(await form(oidc.token, { grant_type: 'authorization_code', code, redirect_uri: CLAUDE, code_verifier: verifier, client_id: flowClient.client_id, resource: MCP }))
      expect(tokens.scope).toBe('openid oauth:read')
      expect(decodeJwt(tokens.access_token).aud).toBe(MCP)
      // Only on the MCP route: anywhere else the token is refused.
      expect((await fetch('/api/test/whoami', { headers: { authorization: `Bearer ${tokens.access_token}` } })).status).toBe(401)
      const tools = await mcpRpc(undefined, 'tools/list', {}, { authorization: `Bearer ${tokens.access_token}` })
      expect(tools.result?.tools.map((tool: Json) => tool.name)).toEqual(['my-oauth-applications'])

      // Refreshing keeps the resource; another resource is refused before anything rotates.
      const wrong = await form(oidc.token, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: flowClient.client_id, resource: `${ISSUER}/api` })
      expect(wrong.status).toBe(400)
      expect(await wrong.json()).toMatchObject({ error: 'invalid_target' })
      const refreshed = await ok(await form(oidc.token, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: flowClient.client_id }))
      expect(decodeJwt(refreshed.access_token).aud).toBe(MCP)
      const dead = await form(oidc.token, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: flowClient.client_id })
      expect(await dead.json()).toMatchObject({ error: 'invalid_grant' })
    })

    it('answers a resource it does not serve with invalid_target and iss, and a code for another resource too', async () => {
      const { verifier, challenge } = pkce()
      const query = authorizeQuery(flowClient.client_id, challenge, { redirect_uri: CLAUDE, resource: 'https://elsewhere.example.com/mcp' })
      const entry = await fetch(`${oidc.authorize}?${query}`, { headers: { cookie: flowUser.cookie }, redirect: 'manual' })
      expect(entry.status).toBe(302)
      const location = new URL(entry.headers.get('location')!)
      expect(location.searchParams.get('error')).toBe('invalid_target')
      expect(location.searchParams.get('iss')).toBe(ISSUER)

      const { redirect } = await consentFlow(flowUser, flowClient.client_id, challenge, { redirect_uri: CLAUDE })
      const exchange = await form(oidc.token, { grant_type: 'authorization_code', code: redirect.searchParams.get('code')!, redirect_uri: CLAUDE, code_verifier: verifier, client_id: flowClient.client_id, resource: `${ISSUER}/other` })
      expect(await exchange.json()).toMatchObject({ error: 'invalid_target' })
    })

    it('reads a Client ID Metadata Document, and writes the client only when a user consents', async () => {
      const { verifier, challenge } = pkce()
      // Claude Code: a port-less `http://localhost/callback` in the document, any port on the request.
      const extra = { redirect_uri: 'http://localhost:4567/callback', scope: 'openid' }
      // Anonymous: off to the sign-in page, nothing written.
      const anonymous = await fetch(`${oidc.authorize}?${authorizeQuery(CIMD, challenge, extra)}`, { redirect: 'manual' })
      expect(anonymous.status, await anonymous.clone().text()).toBe(302)
      expect(anonymous.headers.get('location')).toMatch(/^\/login\?redirect=/)
      staff ??= await user('Staff', 'staff.test')
      expect((await adminList('cimd')).map(app => app.id)).not.toContain(CIMD)

      cimdUser = await user('Cimd')
      const query = authorizeQuery(CIMD, challenge, extra)
      const entry = await fetch(`${oidc.authorize}?${query}`, { headers: { cookie: cimdUser.cookie }, redirect: 'manual' })
      expect(entry.status).toBe(302)
      const consent = await ok(await fetch(`${oauthServerApi.consent}?${query}`, { headers: { cookie: cimdUser.cookie } }))
      expect(consent.application.name).toBe('CIMD Test Client')
      expect(consent.dynamic).toEqual({ source: 'cimd', redirectHost: 'localhost', loopbackOnly: true, metadataUrl: CIMD })
      expect((await adminList('cimd')).map(app => app.id)).not.toContain(CIMD)
      // Fetched once: the rest came from the cache.
      const { fetches } = await $fetch<Json>('/api/test/cimd-fetches')
      expect(fetches.filter((url: string) => url === CIMD)).toHaveLength(1)

      const decision = await ok(await json(cimdUser.cookie, 'POST', oidc.authorize, { ...Object.fromEntries(query), approved: true }))
      const redirect = new URL(decision.redirectUrl)
      expect(redirect.origin).toBe('http://localhost:4567')
      expect(redirect.searchParams.get('iss')).toBe(ISSUER)
      const row = (await adminList('cimd')).find(app => app.id === CIMD)
      expect(row).toMatchObject({ source: 'cimd', dynamic: true, isListed: false, clientType: 'public', metadataUrl: CIMD, name: 'CIMD Test Client' })

      // No resource requested: a dynamic client gets the MCP endpoint anyway.
      const tokens = await ok(await form(oidc.token, { grant_type: 'authorization_code', code: redirect.searchParams.get('code')!, redirect_uri: extra.redirect_uri, code_verifier: verifier, client_id: CIMD }))
      expect(decodeJwt(tokens.access_token).aud).toBe(MCP)
      // The user sees it under Signed-in apps, where it can be signed out of.
      const sessions = await ok(await fetch(oauthServerApi.me.sessions, { headers: { cookie: cimdUser.cookie } })) as unknown as Json[]
      expect(sessions.map(session => session.id)).toContain(CIMD)
    })

    it('refuses documents that name another client, redirect, are too large or not JSON, hosts off the list and unlisted redirects', async () => {
      const { challenge } = pkce()
      const session = cimdUser
      const attempt = (clientId: string, redirectUri = 'http://localhost:4567/callback') =>
        fetch(`${oidc.authorize}?${authorizeQuery(clientId, challenge, { redirect_uri: redirectUri })}`, { headers: { cookie: session.cookie }, redirect: 'manual' })
      for (const path of ['mismatch.json', 'redirect.json', 'big.json', 'html.json', 'missing.json']) {
        expect((await attempt(`https://cimd.example.test/${path}`)).status, path).toBe(400)
      }
      expect((await attempt('https://evil.example.com/client.json')).status).toBe(400)
      expect((await attempt(CIMD, 'http://localhost:4567/elsewhere')).status).toBe(400)
      expect((await attempt(CIMD, 'https://evil.example.com/callback')).status).toBe(400)
    })

    it('keeps dynamic clients read-only for staff: a source filter, disable and delete', async () => {
      staff ??= await user('Staff', 'staff.test')
      const client = await registerOk({ client_name: 'Cursor', redirect_uris: ['cursor://anysphere.cursor-mcp/oauth/callback'] })
      const listed = (await adminList('dynamic')).find(app => app.id === client.client_id)
      expect(listed).toMatchObject({ source: 'dcr', dynamic: true, isListed: false, clientType: 'public', wildcardScopes: false, ownerId: null })
      expect((await adminList('admin')).map(app => app.id)).not.toContain(client.client_id)
      expect((await adminList('config')).map(app => app.id)).toContain('test-mobile')

      await expectApiError(apiClient({ cookie: staff.cookie }).json('PATCH', oauthServerApi.admin.application(client.client_id), { name: 'Renamed' }), 409, 'dynamic_client')
      await ok(await json(staff.cookie, 'PATCH', oauthServerApi.admin.application(client.client_id), { isActive: false }))
      // Registering the same metadata does not bring a disabled client back.
      const again = await register({ client_name: 'Cursor', redirect_uris: ['cursor://anysphere.cursor-mcp/oauth/callback'] })
      expect(again.status).toBe(400)
      expect(await again.json()).toMatchObject({ error: 'invalid_client_metadata' })
      await ok(await json(staff.cookie, 'DELETE', oauthServerApi.admin.application(client.client_id)))
    })

    it('cleans up dynamic clients that were never used or are idle, nothing else', async () => {
      const fresh = await registerOk({ client_name: 'Fresh', redirect_uris: [CLAUDE] })
      const stale = await registerOk({ client_name: 'Stale', redirect_uris: [CLAUDE] })
      // The flow client has no live sign-in left (replaying its rotated refresh token revoked them); the CIMD client has one.
      const longAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
      const result = await $fetch<Json>('/api/test/dynamic-clients', {
        method: 'POST',
        body: {
          backdate: [
            { id: stale.client_id, createdAt: longAgo(2) },
            { id: flowClient.client_id, createdAt: longAgo(200), lastUsedAt: longAgo(100) },
            { id: CIMD, createdAt: longAgo(200), lastUsedAt: longAgo(100) },
          ],
        },
      })
      expect(result.remaining).not.toContain(stale.client_id)
      expect(result.remaining).not.toContain(flowClient.client_id)
      expect(result.remaining).toEqual(expect.arrayContaining([fresh.client_id, CIMD, 'test-mobile']))
      expect(result.unused).toBeGreaterThanOrEqual(1)
      expect(result.idle).toBeGreaterThanOrEqual(1)
    })

    it('limits registrations per client IP', async () => {
      let response: Response | undefined
      for (let attempt = 0; attempt < 15; attempt++) {
        response = await register({ client_name: `Burst ${attempt}`, redirect_uris: [CLAUDE] })
        if (response.status === 429) break
        expect(response.status).toBe(201)
      }
      expect(response!.status).toBe(429)
      expect(Number(response!.headers.get('retry-after'))).toBeGreaterThan(0)
    })
  })
})
