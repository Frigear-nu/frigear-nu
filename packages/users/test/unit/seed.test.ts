import { describe, expect, it, vi } from 'vitest'
import { planSeed } from '@frigear-nu/module-kit/seed/testing'
import { users } from '../../src/runtime/db/schema.sqlite'
import { USER_PHONE_PATTERN } from '../../src/runtime/utils/phone'

// The seed imports its tables from the app's generated schema; here, the module's own.
vi.mock('@nuxthub/db', () => ({ schema: { users } }))

const { default: usersSeed, USERS_SEED_DEFAULT_PERSONAS } = await import('../../src/runtime/server/seed')

const now = '2027-01-01'

describe('users seed', () => {
  it('seeds the neutral default personas and about 15 users without a seed config', async () => {
    const plan = await planSeed({ seeds: [usersSeed], now })
    const rows = plan.rows(users)
    expect(rows).toHaveLength(USERS_SEED_DEFAULT_PERSONAS.length + 12)
    expect(plan.logins.map(login => [login.key, login.email])).toEqual([
      ['admin', 'admin@example.test'],
      ['member', 'member@example.test'],
    ])
    expect(rows[0]).toMatchObject({ id: 900_000_000, name: 'Demo Admin', email: 'admin@example.test' })
    // No phone without the app's `phone` config: a package has no country.
    expect(rows.every(row => row.phone === null)).toBe(true)
    expect(rows.every(row => row.email.endsWith('@example.test'))).toBe(true)
    expect(rows.every(row => row.searchText)).toBe(true)
    expect(rows.every(row => (row.createdAt as Date) <= new Date(now) && (row.updatedAt as Date) <= new Date(now))).toBe(true)
  })

  it('seeds the app\'s personas, about 60 users for demo, and undialable phones when the config sets phone', async () => {
    const plan = await planSeed({
      seeds: [usersSeed],
      now,
      size: 'demo',
      config: {
        locales: ['da', 'en'],
        personas: [{ key: 'admin', name: 'Admin Person', roles: ['admin'] }, { key: 'coordinator', roles: ['coordinator'] }, { key: 'crew', team: 'bar' }],
        phone: { prefix: '+45', undialable: '0', pattern: USER_PHONE_PATTERN },
      },
    })
    const rows = plan.rows(users)
    expect(rows).toHaveLength(3 + 55)
    expect(plan.logins.map(login => login.key)).toEqual(['admin', 'coordinator', 'crew'])
    const phones = rows.map(row => row.phone).filter(Boolean) as string[]
    expect(phones.length).toBeGreaterThan(rows.length / 2)
    expect(phones.every(phone => /^\+45 0\d(?: \d\d){3}$/.test(phone))).toBe(true)
    expect(rows.every(row => row.locale === 'da' || row.locale === 'en')).toBe(true)
    expect(new Set(rows.map(row => row.email)).size).toBe(rows.length)
  })

  it('offers the personas to later seeds through ctx.services.users', async () => {
    const seen: unknown[] = []
    const reader = {
      name: 'reader',
      dependsOn: ['users'],
      tables: [],
      plan(ctx: { services: { users: { personas: () => unknown[], persona: (key: string) => unknown } } }) {
        seen.push(ctx.services.users.personas(), ctx.services.users.persona('crew'))
        expect(() => ctx.services.users.persona('nobody')).toThrow(/no seeded persona/)
      },
    }
    await planSeed({ seeds: [usersSeed, reader as never], now, config: { personas: [{ key: 'crew', roles: ['crew', 'crew'], team: 'bar' }] } })
    const [personas, crew] = seen as [Array<{ key: string }>, { key: string, roles: string[], config: { team: string }, user: { id: number, email: string } }]
    expect(personas.map(persona => persona.key)).toEqual(['crew'])
    expect(crew).toMatchObject({ key: 'crew', roles: ['crew'], config: { team: 'bar' }, user: { id: 900_000_000, email: 'crew@example.test' } })
  })

  it('refuses duplicate persona keys', async () => {
    await expect(planSeed({ seeds: [usersSeed], now, config: { personas: [{ key: 'a' }, { key: 'a' }] } })).rejects.toThrow(/unique/)
  })

  it('plans the same rows for the same seed number', async () => {
    const one = await planSeed({ seeds: [usersSeed], now, seed: 7 })
    const two = await planSeed({ seeds: [usersSeed], now, seed: 7 })
    const other = await planSeed({ seeds: [usersSeed], now, seed: 8 })
    expect(two.rows(users)).toEqual(one.rows(users))
    expect(other.rows(users).map(row => row.name)).not.toEqual(one.rows(users).map(row => row.name))
  })
})
