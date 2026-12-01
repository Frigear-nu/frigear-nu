import { describe, expect, it, vi } from 'vitest'

// Error redirects of the authorization endpoint: `iss` (RFC 9207) on every one, `invalid_target` for a refused resource.
vi.stubGlobal('getOAuthIssuer', () => 'https://id.example.com')

const { authorizeErrorRedirect, authorizeRequestErrorRedirect, parseAuthorizeRequest } = await import('../../src/runtime/server/utils/oauth-authorize')

const request = parseAuthorizeRequest({
  client_id: 'dcr_1',
  redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
  response_type: 'code',
  state: 'xyz',
  code_challenge: 'a'.repeat(43),
  code_challenge_method: 'S256',
  resource: 'https://id.example.com/mcp',
})

describe('authorization error redirects', () => {
  it('carry the issuer when given', () => {
    const url = new URL(authorizeErrorRedirect(request, 'access_denied', undefined, 'https://id.example.com'))
    expect(url.searchParams.get('iss')).toBe('https://id.example.com')
    expect(url.searchParams.get('state')).toBe('xyz')
    expect(new URL(authorizeErrorRedirect(request, 'access_denied')).searchParams.has('iss')).toBe(false)
  })

  it('answer unknown scopes first, then a refused resource, with iss', () => {
    const event = {} as Parameters<typeof authorizeRequestErrorRedirect>[0]
    const scope = new URL(authorizeRequestErrorRedirect(event, { request, unknown: ['nope'], invalidTarget: 'no' })!)
    expect(scope.searchParams.get('error')).toBe('invalid_scope')
    expect(scope.searchParams.get('iss')).toBe('https://id.example.com')
    const target = new URL(authorizeRequestErrorRedirect(event, { request, unknown: [], invalidTarget: 'Not served here.' })!)
    expect(target.searchParams.get('error')).toBe('invalid_target')
    expect(target.searchParams.get('error_description')).toBe('Not served here.')
    expect(target.searchParams.get('iss')).toBe('https://id.example.com')
    expect(authorizeRequestErrorRedirect(event, { request, unknown: [] })).toBeNull()
  })

  it('takes one resource on the request', () => {
    expect(request.resource).toBe('https://id.example.com/mcp')
    expect(() => parseAuthorizeRequest({ ...request, resource: ['a', 'b'] })).toThrow()
  })
})
