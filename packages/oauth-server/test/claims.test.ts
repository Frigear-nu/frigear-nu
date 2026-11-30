import { describe, expect, it, vi } from 'vitest'
import type { OAuthApplication, OAuthUser } from '../src/types'

// `buildClaims` without a server: the hook is a no-op.
vi.stubGlobal('useNitroApp', () => ({ hooks: { callHook: async () => {} } }))

const { buildClaims } = await import('../src/runtime/server/utils/oauth-access')

const application = { id: 'app_1' } as OAuthApplication
const user = (values: Partial<OAuthUser> = {}) => ({ id: 7, name: 'Ada', email: 'ada@example.test', avatar: null, ...values }) as OAuthUser

describe('buildClaims email_verified', () => {
  it('asserts email_verified from emailVerifiedAt, next to email', async () => {
    const verified = await buildClaims({ user: user({ emailVerifiedAt: new Date() }), application, scope: ['openid', 'email'], roles: [], tokenType: 'id_token' })
    expect(verified).toMatchObject({ email: 'ada@example.test', email_verified: true })

    const unverified = await buildClaims({ user: user({ emailVerifiedAt: null }), application, scope: ['openid', 'email'], roles: [], tokenType: 'id_token' })
    expect(unverified).toMatchObject({ email: 'ada@example.test', email_verified: false })
  })

  it('leaves both out without the email scope and in access tokens', async () => {
    const noScope = await buildClaims({ user: user({ emailVerifiedAt: new Date() }), application, scope: ['openid'], roles: [], tokenType: 'id_token' })
    expect(noScope).not.toHaveProperty('email_verified')
    const access = await buildClaims({ user: user({ emailVerifiedAt: new Date() }), application, scope: ['openid', 'email'], roles: [], tokenType: 'access_token' })
    expect(access).not.toHaveProperty('email')
    expect(access).not.toHaveProperty('email_verified')
  })
})

describe('buildClaims picture', () => {
  it('keeps an uploaded avatar\'s stored URL, makes a bare path absolute against the issuer, and keeps any other URL', async () => {
    const stored = await buildClaims({ user: user({ avatar: 'https://site.example.test/api/users/avatars/7/avatar-1a2b3c4d.webp' }), application, scope: ['openid', 'profile'], roles: [], tokenType: 'id_token', issuer: 'https://id.example.test' })
    expect(stored).toMatchObject({ picture: 'https://site.example.test/api/users/avatars/7/avatar-1a2b3c4d.webp' })
    const uploaded = await buildClaims({ user: user({ avatar: '/api/users/avatars/7/avatar-1a2b3c4d.webp' }), application, scope: ['openid', 'profile'], roles: [], tokenType: 'id_token', issuer: 'https://id.example.test' })
    expect(uploaded).toMatchObject({ picture: 'https://id.example.test/api/users/avatars/7/avatar-1a2b3c4d.webp' })
    const external = await buildClaims({ user: user({ avatar: 'https://cdn.example.test/ada.png' }), application, scope: ['openid', 'profile'], roles: [], tokenType: 'userinfo', issuer: 'https://id.example.test' })
    expect(external).toMatchObject({ picture: 'https://cdn.example.test/ada.png' })
    const none = await buildClaims({ user: user(), application, scope: ['openid', 'profile'], roles: [], tokenType: 'id_token', issuer: 'https://id.example.test' })
    expect(none).not.toHaveProperty('picture')
  })
})
