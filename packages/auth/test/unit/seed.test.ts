import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { defineSeed } from '@frigear-nu/module-kit/seed'
import { planSeed } from '@frigear-nu/module-kit/seed/testing'
import { deriveSeedPassword, SEED_PASSWORD_LENGTH } from '../../src/runtime/utils/seed-password'
import { seedAccess } from '../../src/runtime/access'

// `users` as an app with auth has it: the users module's columns (a few) and auth's extension.
const users = sqliteTable('users', {
  id: integer().primaryKey({ autoIncrement: true }),
  name: text().notNull(),
  email: text().notNull().unique(),
  createdAt: integer({ mode: 'timestamp' }).notNull(),
  password: text(),
  emailVerifiedAt: integer({ mode: 'timestamp' }),
})

const runtimeConfig: { appSecret?: string } = {}
vi.mock('@nuxthub/db', () => ({ schema: { users } }))
vi.mock('nitropack/runtime', () => ({ useRuntimeConfig: () => runtimeConfig }))

const { default: authSeed } = await import('../../src/runtime/server/seed')
const { authSeedPassword } = await import('../../src/runtime/server/seed-password')

// A stand-in for the users seed: two people.
const usersSeed = defineSeed({
  name: 'users',
  tables: [users],
  plan(ctx) {
    for (const name of ['admin', 'member']) ctx.row(users, { id: ctx.userId(), name, email: ctx.email(name), createdAt: ctx.at('-10d') })
  },
})

const SECRET = 'a-test-app-secret-of-at-least-32-characters'
const hashPassword = vi.fn(async (password: string) => `hashed:${password}`)

beforeEach(() => {
  vi.stubGlobal('hashPassword', hashPassword)
  hashPassword.mockClear()
  delete process.env.FRIGEAR_SEED_PASSWORD
  runtimeConfig.appSecret = SECRET
})

afterEach(() => {
  vi.unstubAllGlobals()
  delete process.env.FRIGEAR_SEED_PASSWORD
})

describe('deriveSeedPassword', () => {
  it('is stable for one secret, differs between secrets, and never equals the secret', async () => {
    const one = await deriveSeedPassword(SECRET)
    expect(await deriveSeedPassword(SECRET)).toBe(one)
    expect(await deriveSeedPassword(`${SECRET}x`)).not.toBe(one)
    expect(one).not.toBe(SECRET)
    expect(one).toHaveLength(SEED_PASSWORD_LENGTH)
    expect(one).toMatch(/^[\w-]+$/)
    // A secret of exactly the password's length is not given back either.
    const short = 'x'.repeat(SEED_PASSWORD_LENGTH)
    expect(await deriveSeedPassword(short)).not.toBe(short)
  })

  it('refuses an empty secret', async () => {
    await expect(deriveSeedPassword('')).rejects.toThrow(/secret/)
  })
})

describe('authSeedPassword', () => {
  it('takes FRIGEAR_SEED_PASSWORD first', async () => {
    process.env.FRIGEAR_SEED_PASSWORD = '  from-the-manager  '
    expect(await authSeedPassword()).toEqual({ password: 'from-the-manager', derived: false })
  })

  it('falls back to the password derived from NUXT_APP_SECRET, and says so', async () => {
    expect(await authSeedPassword()).toEqual({ password: await deriveSeedPassword(SECRET), derived: true })
  })

  it('fails with neither, never using a password written in code', async () => {
    runtimeConfig.appSecret = ''
    await expect(authSeedPassword()).rejects.toThrow(/FRIGEAR_SEED_PASSWORD/)
  })
})

describe('auth seed', () => {
  it('gives every seeded user the one hashed password and a verified email in the users step', async () => {
    const plan = await planSeed({ seeds: [authSeed, usersSeed], now: '2027-01-01', writing: 'users' })
    const rows = plan.rows(users)
    expect(rows).toHaveLength(2)
    const expected = `hashed:${await deriveSeedPassword(SECRET)}`
    expect(rows.map(row => row.password)).toEqual([expected, expected])
    expect(rows.every(row => row.emailVerifiedAt instanceof Date)).toBe(true)
    expect(hashPassword).toHaveBeenCalledTimes(1)
  })

  it('hashes nothing and needs no password in the other steps', async () => {
    runtimeConfig.appSecret = ''
    const plan = await planSeed({ seeds: [authSeed, usersSeed], now: '2027-01-01', writing: 'auth' })
    expect(plan.rows(users).map(row => row.password)).toEqual([null, null])
    expect(hashPassword).not.toHaveBeenCalled()
  })

  it('fails the users step without a password source', async () => {
    runtimeConfig.appSecret = ''
    await expect(planSeed({ seeds: [authSeed, usersSeed], now: '2027-01-01', writing: 'users' })).rejects.toThrow(/FRIGEAR_SEED_PASSWORD/)
  })
})

describe('seed:run', () => {
  it('is a session-only permission granted to admin', () => {
    expect(seedAccess.permissions.run).toBe('seed:run')
    expect(seedAccess.definitions.permissions.run).toMatchObject({ name: 'seed:run', sessionOnly: true, grantTo: ['admin'] })
  })
})
