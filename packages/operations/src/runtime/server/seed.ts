import { schema } from '@nuxthub/db'
import { defineSeed } from '@frigear-nu/module-kit/seed'
import type { SeedContext } from '@frigear-nu/module-kit/seed'
import type { Table } from 'drizzle-orm'
import type { OperationWristbandSource } from '../../types'
import {
  NEUTRAL_OPERATION_ITEMS,
  operationsSeedSettings,
  sampleOperationVenueLayout,
  seedOperationLocation,
  seedOperationSlug,
  seedOperationStatus,
  seedOperationVenueLayout,
  seedOperationVenuePlacement,
} from '../seed'
import type { OperationSeedItem, OperationsSeedSettings } from '../seed'
import type { operationWristbands } from './db/wristbands.sqlite'

// `operation_wristbands` exists only when `@frigear-nu/users` is installed (and `users` only then too).
const tables = schema as unknown as Record<string, Table | undefined>
const wristbandsTable = tables.operationWristbands as typeof operationWristbands | undefined
const usersTable = tables.users

/**
 * Operations from the app's seed config (`modules.operations.items`), or two neutral ones. Status follows `now`
 * (`seedOperationStatus`), venue layouts and locations are checked with the maps schemas. With `@frigear-nu/users` and
 * a users seed, people of the operations that have started get wristbands, stored the way bands from before encryption
 * are (plain number, no hash): the wristband routes seal them with the server's key on first access, so the seed
 * needs no secret. `searchText` is filled by the `reindex` step.
 */
export default defineSeed({
  name: 'operations',
  dependsOn: ['users'],
  optional: ['users'],
  tables: [schema.operations, ...(wristbandsTable ? [wristbandsTable] : [])],
  settings: operationsSeedSettings,
  plan(ctx, settings) {
    const items = settings.items ?? NEUTRAL_OPERATION_ITEMS
    const operations = items.map(item => planOperation(ctx, settings, item))
    if (!wristbandsTable || !usersTable) return
    const people = ctx.refs(usersTable).all() as Array<{ id: number, email?: string }>
    if (!people.length) return
    const staffId = staffUserId(ctx, people)
    for (const [index, operation] of operations.entries()) {
      if (operation.startsAt.getTime() > ctx.now.getTime()) continue
      planWristbands(ctx, wristbandsTable, { operation, index, people, staffId, count: ctx.count(settings.wristbands) })
    }
  },
})

type PlannedOperation = { id: string, startsAt: Date, endsAt: Date }

function planOperation(ctx: SeedContext, settings: OperationsSeedSettings, item: OperationSeedItem): PlannedOperation {
  const startsAt = ctx.at(item.startsIn)
  const endsAt = ctx.at(`+${item.days}d`, startsAt)
  const venueLayout = item.venueLayout === 'sample'
    ? sampleOperationVenueLayout({ t: ctx.t, stations: ctx.count(settings.stations), chance: ctx.rng.chance })
    : item.venueLayout ? seedOperationVenueLayout(item.venueLayout) : null
  const id = ctx.id('opr')
  ctx.row(schema.operations, {
    id,
    slug: seedOperationSlug(item.key),
    name: typeof item.name === 'string' ? item.name : ctx.t(item.name),
    description: item.description === undefined ? null : typeof item.description === 'string' ? item.description : ctx.t(item.description),
    hostName: item.hostName ?? null,
    hostUrl: item.hostUrl ?? null,
    startsAt,
    endsAt,
    schedule: item.schedule ?? null,
    location: seedOperationLocation(item.location),
    venueLayout,
    venuePlacement: item.venuePlacement ? seedOperationVenuePlacement(item.venuePlacement) : null,
    status: seedOperationStatus(startsAt, endsAt, ctx.now),
    public: item.public,
    eventId: null,
    // Made some weeks before it starts (and never after `now`), last touched today or when it started.
    createdAt: ctx.at('-45d', startsAt < ctx.now ? startsAt : ctx.now),
    updatedAt: startsAt < ctx.now ? startsAt : ctx.now,
  })
  return { id, startsAt, endsAt }
}

/** What operations reads of the users seed's `ctx.services.users` (typed by `@frigear-nu/users`, an optional peer). */
type UsersSeedPersonas = { personas: () => Array<{ roles?: string[], user: { id: number } }> }

/**
 * The user of the first `admin` persona, who adds and revokes bands; else nobody. From the users seed's personas
 * (which include its defaults), else from the app's `personas` (email `<key>@<domain>`).
 */
function staffUserId(ctx: SeedContext, people: Array<{ id: number, email?: string }>): number | null {
  const users = (ctx.services as unknown as { users?: UsersSeedPersonas }).users
  if (users) return users.personas().find(persona => persona.roles?.includes('admin'))?.user.id ?? null
  const persona = (ctx.config.personas ?? []).find(candidate => candidate.roles?.includes('admin'))
  if (!persona) return null
  const local = `${persona.key.toLowerCase()}@`
  return people.find(person => person.email?.toLowerCase().startsWith(local))?.id ?? null
}

const HOUR = 3_600_000

function planWristbands(ctx: SeedContext, table: typeof operationWristbands, input: { operation: PlannedOperation, index: number, people: Array<{ id: number }>, staffId: number | null, count: number }) {
  const { operation, staffId } = input
  const holders = ctx.rng.pickMany(input.people, Math.min(input.count, input.people.length))
  const latest = Math.min(ctx.now.getTime(), operation.endsAt.getTime())
  let serial = 0
  const number = () => `D${input.index + 1}-${String(++serial).padStart(4, '0')}`
  const nfcUid = () => `04${Array.from({ length: 6 }, () => ctx.rng.int(0, 15).toString(16)).join('').toUpperCase()}`
  const at = (from: number) => new Date(Math.min(latest, from + ctx.rng.int(0, 36) * HOUR))

  for (const holder of holders) {
    const source = ctx.rng.weighted({ import: 4, manual: 3, self: 2, station: 1 }) satisfies OperationWristbandSource
    // Self-registration and pairing read the chip; staff and imports have it on half the bands.
    const withChip = source === 'self' || source === 'station' || ctx.rng.chance(0.5)
    const createdAt = at(operation.startsAt.getTime())
    const createdBy = source === 'self' ? holder.id : staffId
    const fate = ctx.rng.weighted({ active: 16, lost: 3, revoked: 1 })
    const band = { operationId: operation.id, userId: holder.id, source, createdAt, createdBy, numberHash: null, nfcUidHash: null, note: null }
    if (fate === 'active') {
      ctx.row(table, { ...band, id: ctx.id('owb'), number: number(), nfcUid: withChip ? nfcUid() : null, status: 'active', updatedAt: createdAt })
      continue
    }
    const revokedAt = at(createdAt.getTime())
    ctx.row(table, {
      ...band,
      id: ctx.id('owb'),
      number: number(),
      nfcUid: withChip ? nfcUid() : null,
      status: fate,
      revokedAt,
      revokedBy: staffId,
      revokedReason: fate,
      updatedAt: revokedAt,
    })
    // A lost band is replaced at the info desk.
    if (fate === 'lost') {
      ctx.row(table, { ...band, id: ctx.id('owb'), number: number(), nfcUid: null, source: 'manual', createdAt: revokedAt, createdBy: staffId, status: 'active', updatedAt: revokedAt })
    }
  }
}
