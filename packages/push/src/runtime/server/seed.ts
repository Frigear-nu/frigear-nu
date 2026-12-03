import { schema } from '@nuxthub/db'
import { and, not } from 'drizzle-orm'
import { z } from 'zod'
import { defineSeed, matchSeedRows } from '@frigear-nu/module-kit/seed'
import type { SeedContext } from '@frigear-nu/module-kit/seed'
import type {} from '@frigear-nu/users'
import type { PushPlatform, PushProvider } from '../../types'

/** Every seeded token: visibly fake, so no one mistakes it for a device (`seed-` and 32 hex digits). */
export const SEED_PUSH_TOKEN = /^seed-[0-9a-f]{32}$/

const share = (value: number) => z.number().min(0).max(1).default(value)

/** `modules.push` of the app's seed config. */
export const pushSeedSettings = z.object({
  /** The share of filler users with a phone registered. Every persona has one. */
  devices: share(0.4),
  /** The share of devices revoked (FCM or APNs reported the token dead). */
  revoked: share(0.1),
})

type PushSeedSettings = z.output<typeof pushSeedSettings>

/**
 * Registered phones of the seeded users: one per persona (two for the first), and one for a share of the filler users,
 * a few of them revoked. Tokens are visibly fake (`seed-<hex>`), so a push to one is refused by FCM and APNs, and the seed
 * registers no provider and sends nothing. Only user devices: devices of other owners (`ownerType`) belong to the
 * module that registers them.
 */
export default defineSeed({
  name: 'push',
  dependsOn: ['users'],
  tables: [schema.pushDevices],
  settings: pushSeedSettings,
  cleanup: {
    // Devices someone registered while signed in as a seeded user, before the seeded users go.
    also: [matchSeedRows(schema.pushDevices, (t, seed) => and(not(seed.marked(t.id)), seed.marked(t.userId))!)],
  },
  plan(ctx, settings) {
    const personas = ctx.services.users.personas()
    const personaIds = new Set(personas.map(persona => persona.user.id))
    personas.forEach((persona, index) => {
      for (let device = 0; device < (index === 0 ? 2 : 1); device++) planDevice(ctx, settings, persona.user, { revocable: false })
    })
    for (const user of ctx.refs(schema.users).all()) {
      if (personaIds.has(user.id as number) || !ctx.rng.chance(settings.devices)) continue
      planDevice(ctx, settings, { id: user.id as number, createdAt: user.createdAt as Date }, { revocable: true })
    }
  },
  validate(plan) {
    const errors: string[] = []
    const users = new Set(plan.rows(schema.users).map(user => user.id))
    for (const row of plan.rows(schema.pushDevices)) {
      if (!SEED_PUSH_TOKEN.test(row.token)) errors.push(`push_devices ${row.id}: the token must look fake (seed-<hex>).`)
      if (row.userId === null || row.userId === undefined || !users.has(row.userId)) errors.push(`push_devices ${row.id}: it belongs to no seeded user.`)
      if (row.ownerType || row.ownerId) errors.push(`push_devices ${row.id}: only user devices are seeded.`)
      if (row.platform !== 'ios' && row.platform !== 'android') errors.push(`push_devices ${row.id}: "${row.platform}" is not an app platform.`)
      if (row.platform === 'android' && row.provider !== 'fcm') errors.push(`push_devices ${row.id}: an android token is FCM's.`)
      if (row.secretHash) errors.push(`push_devices ${row.id}: a seeded device has no installation secret.`)
    }
    return errors
  },
})

/** One device of `user`, registered after the user was created and last seen since. */
function planDevice(ctx: SeedContext<PushSeedSettings>, settings: PushSeedSettings, user: { id: number, createdAt: Date }, options: { revocable: boolean }): void {
  const platform: PushPlatform = ctx.rng.weighted({ ios: 1, android: 1 })
  const provider: PushProvider = platform === 'android' ? 'fcm' : ctx.rng.weighted({ fcm: 1, apns: 1 })
  const from = user.createdAt < ctx.now ? user.createdAt : ctx.at('-30d')
  const span = Math.max(0, ctx.now.getTime() - from.getTime())
  const createdAt = new Date(from.getTime() + Math.floor(ctx.rng.next() * span * 0.8))
  const lastSeenAt = new Date(createdAt.getTime() + Math.floor(ctx.rng.next() * (ctx.now.getTime() - createdAt.getTime())))
  const revoked = options.revocable && ctx.rng.chance(settings.revoked)
  ctx.row(schema.pushDevices, {
    id: ctx.id('psd'),
    userId: user.id,
    ownerType: null,
    ownerId: null,
    platform,
    token: `seed-${Array.from({ length: 32 }, () => ctx.rng.int(0, 15).toString(16)).join('')}`,
    provider,
    appId: null,
    locale: ctx.rng.pick(ctx.locales),
    lastSeenAt,
    createdAt,
    revokedAt: revoked ? lastSeenAt : null,
    secretHash: null,
    failures: 0,
  })
}
