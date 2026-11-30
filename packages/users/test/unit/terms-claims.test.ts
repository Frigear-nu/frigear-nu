import { beforeEach, describe, expect, it, vi } from 'vitest'
import { matchUsersTermsClaim, toUsersTermsClaim } from '../../src/runtime/utils/terms-claim'

// The `terms` claim both ways: published from the latest acceptance (`oauth:claims` of `@frigear-nu/oauth-server`),
// and recorded at a frigear.nu login (`auth:frigear:login` of `@frigear-nu/auth`) when the terms are the same.
const latest: { row: Record<string, unknown> | undefined } = { row: undefined }
vi.mock('@nuxthub/db', () => ({
  schema: { userTermsAcceptances: { userId: 'userId', acceptedAt: 'acceptedAt', id: 'id' } },
  db: { select: () => ({ from: () => ({ where: () => ({ orderBy: () => ({ limit: async () => (latest.row ? [latest.row] : []) }) }) }) }) },
}))
vi.mock('drizzle-orm', () => ({ eq: () => ({}), desc: () => ({}) }))
vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)

const config = { version: '2026-01', url: '/legal/terms', hashes: { en: 'hash-en', da: 'hash-da' } }
const recorded: Array<{ userId: number, input: Record<string, unknown> }> = []
const status = { upToDate: false }
vi.stubGlobal('usersTermsConfig', () => config)
vi.stubGlobal('usersTermsStatus', async () => status)
vi.stubGlobal('usersRecordTermsAcceptance', async (_event: unknown, userId: number, input: Record<string, unknown>) => {
  recorded.push({ userId, input })
})

const { addUserTermsClaim } = await import('../../src/runtime/server/plugins/terms-claims')
const { storeFrigearTermsClaim } = await import('../../src/runtime/server/plugins/terms')

beforeEach(() => {
  latest.row = undefined
  recorded.length = 0
  status.upToDate = false
})

const claim = { version: '2026-01', locale: 'da', content_hash: 'hash-da', accepted_at: 1_767_225_600 }

describe('toUsersTermsClaim', () => {
  it('turns a history row into the claim, in epoch seconds', () => {
    expect(toUsersTermsClaim({ version: '2026-01', locale: 'da', contentHash: 'hash-da', acceptedAt: 1_767_225_600_999 })).toEqual(claim)
    expect(toUsersTermsClaim({ version: '2026-01', locale: 'da', contentHash: 'hash-da', acceptedAt: new Date(1_767_225_600_000) })).toEqual(claim)
  })
})

describe('matchUsersTermsClaim', () => {
  it('matches the current version with the hash of one of the files', () => {
    expect(matchUsersTermsClaim(claim, config)).toEqual({ locale: 'da', acceptedAt: 1_767_225_600_000 })
    // Another locale code, the same text: the file with that hash.
    expect(matchUsersTermsClaim({ ...claim, locale: 'da-DK' }, config)).toEqual({ locale: 'da', acceptedAt: 1_767_225_600_000 })
  })

  it('ignores other terms, other versions and malformed claims', () => {
    expect(matchUsersTermsClaim({ ...claim, content_hash: 'other' }, config)).toBeNull()
    expect(matchUsersTermsClaim({ ...claim, version: '2025-01' }, config)).toBeNull()
    expect(matchUsersTermsClaim({ ...claim, accepted_at: 'yesterday' }, config)).toBeNull()
    expect(matchUsersTermsClaim({ ...claim, accepted_at: 0 }, config)).toBeNull()
    expect(matchUsersTermsClaim('2026-01', config)).toBeNull()
    expect(matchUsersTermsClaim(undefined, config)).toBeNull()
  })

  it('never dates an acceptance in the future', () => {
    expect(matchUsersTermsClaim(claim, config, 1_000)?.acceptedAt).toBe(1_000)
  })
})

describe('addUserTermsClaim', () => {
  const ctx = (overrides: Partial<Parameters<typeof addUserTermsClaim>[0]> = {}) => ({
    user: { id: 1 },
    scope: ['openid', 'profile'],
    tokenType: 'id_token',
    claims: {} as Record<string, unknown>,
    ...overrides,
  })

  it('publishes the latest acceptance with the profile scope', async () => {
    latest.row = { version: '2026-01', locale: 'da', contentHash: 'hash-da', acceptedAt: 1_767_225_600_000 }
    const id = ctx()
    await addUserTermsClaim(id)
    expect(id.claims.terms).toEqual(claim)
  })

  it('leaves access tokens bare, needs the profile scope and an acceptance, and never replaces a claim', async () => {
    latest.row = { version: '2026-01', locale: 'da', contentHash: 'hash-da', acceptedAt: 1_767_225_600_000 }
    for (const c of [ctx({ tokenType: 'access_token' }), ctx({ scope: ['openid', 'email'] })]) {
      await addUserTermsClaim(c)
      expect(c.claims).not.toHaveProperty('terms')
    }
    const taken = ctx({ claims: { terms: 'host' } })
    await addUserTermsClaim(taken)
    expect(taken.claims.terms).toBe('host')
    latest.row = undefined
    const none = ctx()
    await addUserTermsClaim(none)
    expect(none.claims).not.toHaveProperty('terms')
  })
})

describe('storeFrigearTermsClaim', () => {
  it('records the same terms as accepted elsewhere, at the time they were accepted', async () => {
    await storeFrigearTermsClaim({ user: { id: 7 }, claims: { terms: claim } })
    expect(recorded).toEqual([{ userId: 7, input: { locale: 'da', source: 'oauth', acceptedAt: 1_767_225_600_000 } }])
  })

  it('records nothing for other terms, without a claim, or when this version is already accepted here', async () => {
    await storeFrigearTermsClaim({ user: { id: 7 }, claims: { terms: { ...claim, content_hash: 'other' } } })
    await storeFrigearTermsClaim({ user: { id: 7 }, claims: {} })
    status.upToDate = true
    await storeFrigearTermsClaim({ user: { id: 7 }, claims: { terms: claim } })
    expect(recorded).toEqual([])
  })
})
