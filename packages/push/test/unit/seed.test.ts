import { describe, expect, it, vi } from 'vitest'
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { defineSeed } from '@frigear-nu/module-kit/seed'
import type { SeedDefinition } from '@frigear-nu/module-kit/seed'
import { planSeed } from '@frigear-nu/module-kit/seed/testing'
import type { UsersSeedPersona, UsersSeedServices } from '@frigear-nu/users'
import * as pushSchema from '../../src/runtime/server/db/schema.sqlite'

const users = sqliteTable('users', {
  id: integer().primaryKey({ autoIncrement: true }),
  email: text().notNull().unique(),
  name: text().notNull(),
  createdAt: integer({ mode: 'timestamp' }).notNull(),
})
vi.mock('@nuxthub/db', () => ({ schema: { ...pushSchema, users } }))

const { default: pushSeed, SEED_PUSH_TOKEN } = await import('../../src/runtime/server/seed')
const { pushDevices } = pushSchema

/** A stand-in for the users seed with its `ctx.services.users` contract: the personas, then 40 filler people. */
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
      const user = { id: ctx.userId(), email: ctx.email(persona.key), name: persona.key, createdAt: ctx.at('-120d') }
      ctx.row(users, user)
      ctx.services.users.addPersona({ key: persona.key, roles: persona.roles ?? [], config: persona, user })
    }
    for (let index = 0; index < 40; index++) ctx.row(users, { id: ctx.userId(), email: ctx.email(`filler ${index}`), name: `Filler ${index}`, createdAt: ctx.at('-60d') })
  },
}) as SeedDefinition

const now = '2027-03-01T00:00:00.000Z'
const plan = (modules: Record<string, unknown> = {}) => planSeed({
  seeds: [pushSeed as SeedDefinition, usersSeed],
  config: { locales: ['da', 'en'], personas: [{ key: 'admin', roles: ['admin'] }, { key: 'member' }], modules },
  now,
})

describe('push seed', () => {
  it('registers fake devices for the personas and some filler users, and nothing for other owners', async () => {
    const result = await plan()
    const devices = result.rows(pushDevices)
    const [admin, member] = result.rows(users)
    expect(devices.filter(device => device.userId === admin!.id)).toHaveLength(2)
    expect(devices.filter(device => device.userId === member!.id)).toHaveLength(1)
    const filler = devices.filter(device => device.userId !== admin!.id && device.userId !== member!.id)
    expect(filler.length).toBeGreaterThan(5)
    expect(filler.length).toBeLessThan(30)
    for (const device of devices) {
      expect(device.id).toMatch(/^psd_seed_/)
      expect(device.token).toMatch(SEED_PUSH_TOKEN)
      expect(device.ownerType).toBeNull()
      expect(device.secretHash).toBeNull()
      expect(['ios', 'android']).toContain(device.platform)
      if (device.platform === 'android') expect(device.provider).toBe('fcm')
      expect((device.createdAt as Date).getTime()).toBeLessThanOrEqual((device.lastSeenAt as Date).getTime())
      expect((device.lastSeenAt as Date).getTime()).toBeLessThanOrEqual(new Date(now).getTime())
    }
    expect(new Set(devices.map(device => device.token)).size).toBe(devices.length)
  })

  it('revokes a share of the filler devices, never a persona\'s', async () => {
    const result = await plan({ push: { devices: 1, revoked: 0.5 } })
    const devices = result.rows(pushDevices)
    const personaIds = new Set(result.rows(users).slice(0, 2).map(user => user.id))
    expect(devices.filter(device => personaIds.has(device.userId!)).every(device => device.revokedAt === null)).toBe(true)
    const revoked = devices.filter(device => device.revokedAt)
    expect(revoked.length).toBeGreaterThan(5)
    for (const device of revoked) expect(device.revokedAt).toEqual(device.lastSeenAt)
    expect((await plan({ push: { devices: 0 } })).rows(pushDevices)).toHaveLength(3)
  })

  it('plans the same devices for the same seed', async () => {
    expect((await plan()).rows(pushDevices)).toEqual((await plan()).rows(pushDevices))
  })
})
