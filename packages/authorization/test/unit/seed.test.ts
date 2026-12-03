import { describe, expect, it, vi } from 'vitest'
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { defineSeed } from '@frigear-nu/module-kit/seed'
import { planSeed } from '@frigear-nu/module-kit/seed/testing'
import type { UsersSeedPersona, UsersSeedServices } from '@frigear-nu/users'
import { authorizationUserRoles } from '../../src/runtime/server/db/schema.sqlite'

const users = sqliteTable('users', {
  id: integer().primaryKey({ autoIncrement: true }),
  email: text().notNull().unique(),
  name: text().notNull(),
  createdAt: integer({ mode: 'timestamp' }).notNull(),
  role: text().notNull().default('user'),
})
vi.mock('@nuxthub/db', () => ({ schema: { users, authorizationUserRoles } }))

const { default: authorizationSeed } = await import('../../src/runtime/server/seed')

// A stand-in for the users seed with its `ctx.services.users` contract: the personas of the config, then a filler user.
const usersSeed = defineSeed({
  name: 'users',
  tables: [users],
  services: (): UsersSeedServices => {
    const personas: UsersSeedPersona[] = []
    return {
      personas: () => [...personas],
      persona: key => personas.find(persona => persona.key === key)!,
      addPersona: persona => void personas.push(persona),
    }
  },
  plan(ctx) {
    for (const persona of ctx.config.personas ?? []) {
      const user = { id: ctx.userId(), email: ctx.email(persona.key), name: persona.key, createdAt: ctx.at('-5d') }
      ctx.row(users, user)
      ctx.services.users.addPersona({ key: persona.key, roles: persona.roles ?? [], config: persona, user })
    }
    ctx.row(users, { id: ctx.userId(), email: ctx.email('filler'), name: 'Filler', createdAt: ctx.at('-1d') })
  },
})

describe('authorization seed', () => {
  it('stores the personas\' roles as manual role assignments, and leaves users.role alone', async () => {
    const plan = await planSeed({
      seeds: [authorizationSeed, usersSeed],
      now: '2027-01-01',
      config: { personas: [{ key: 'admin', roles: ['admin'] }, { key: 'lead', roles: ['coordinator', 'crew'] }, { key: 'member' }] },
    })
    const rows = plan.rows(authorizationUserRoles)
    expect(rows.map(row => [row.userId, row.role, row.source])).toEqual([
      [900_000_000, 'admin', 'manual'],
      [900_000_001, 'coordinator', 'manual'],
      [900_000_001, 'crew', 'manual'],
    ])
    expect(rows.every(row => row.grantedBy === null && row.createdAt instanceof Date)).toBe(true)
    // `users.role` keeps its default: the stored role of earlier releases is not used for seeded people.
    expect(plan.rows(users).every(row => row.role === undefined)).toBe(true)
  })

  it('seeds no roles without personas that have any', async () => {
    const plan = await planSeed({ seeds: [authorizationSeed, usersSeed], now: '2027-01-01', config: { personas: [{ key: 'member' }] } })
    expect(plan.rows(authorizationUserRoles)).toEqual([])
  })
})
