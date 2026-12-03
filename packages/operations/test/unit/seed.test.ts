import { describe, expect, it } from 'vitest'
import { schema } from '@nuxthub/db'
import { defineSeed } from '@frigear-nu/module-kit/seed'
import type { SeedDefinition } from '@frigear-nu/module-kit/seed'
import { planSeed } from '@frigear-nu/module-kit/seed/testing'
import { planeFeatureCollectionSchema } from '@frigear-nu/maps/schemas'
import { SeedMapsError, parseSeedPlaneLayout } from '@frigear-nu/maps/seed'
import operationsSeed from '../../src/runtime/server/seed'
import { OPERATIONS_SEED_KINDS, operationsSeedSettings, seedOperationKey, seedOperationStatus } from '../../src/runtime/seed'
import { OPERATIONS_VENUE_KINDS, OPERATION_WRISTBAND_SOURCES, isOperationWristbandNfcUid, isValidOperationSlug } from '../../src/runtime/utils'
import type { OperationVenueLayout } from '../../src/types'

const now = '2027-03-01T00:00:00.000Z'
const config = { locales: ['da', 'en'], personas: [{ key: 'admin', roles: ['admin'] }, { key: 'crew' }] }
const seeds = [operationsSeed] as SeedDefinition[]

/** A stand-in for the users seed (a later PR): personas, then filler people. */
const usersSeed = defineSeed({
  name: 'users',
  tables: [schema.users],
  plan(ctx) {
    for (const persona of ctx.config.personas ?? []) {
      ctx.row(schema.users, { id: ctx.userId(), name: persona.key, email: ctx.email(persona.key) })
    }
    for (let index = 0; index < 30; index++) {
      const name = ctx.faker.person.fullName()
      ctx.row(schema.users, { id: ctx.userId(), name, email: ctx.email(name) })
    }
  },
}) as SeedDefinition

type OperationRow = typeof schema.operations.$inferInsert

const operationRows = async (options: Parameters<typeof planSeed>[0]) =>
  (await planSeed(options)).rows(schema.operations) as OperationRow[]

describe('operations seed', () => {
  it('falls back to two neutral operations without a location', async () => {
    const rows = await operationRows({ seeds, config, now })
    expect(rows.map(row => row.name)).toEqual([{ da: 'Operation 1', en: 'Operation 1' }, { da: 'Operation 2', en: 'Operation 2' }])
    expect(rows.map(row => row.slug)).toEqual(['demo-operation-1', 'demo-operation-2'])
    expect(rows.map(row => row.status)).toEqual(['active', 'planning'])
    for (const row of rows) {
      expect(row.location).toBeNull()
      expect(row.hostName).toBeNull()
      expect(row.id).toMatch(/^opr_seed_/)
      expect(isValidOperationSlug(row.slug)).toBe(true)
      expect(row.endsAt!.getTime()).toBeGreaterThanOrEqual(row.startsAt.getTime())
    }
    expect(rows[0]!.venueLayout).not.toBeNull()
    expect(rows[1]!.venueLayout).toBeNull()
  })

  it('makes the app\'s items, with the status following now', async () => {
    const items = [
      { key: 'past', name: 'Past', startsIn: '-2mo', days: 3 },
      { key: 'running', name: { da: 'Kører', en: 'Running' }, startsIn: '-1d', days: 4, location: { name: 'Somewhere', address: 'Example road 1', point: { lat: 10, lng: 20 }, radiusMeters: 250 } },
      { key: 'soon', name: 'Soon', startsIn: '+2w', days: 2, schedule: { type: 'always' }, buildUpDays: 3 },
      { key: 'later', name: 'Later', startsIn: '+7mo', days: 8, public: false },
    ]
    const rows = await operationRows({ seeds, config: { ...config, modules: { operations: { items } } }, now })
    expect(rows.map(row => [seedOperationKey(row.slug), row.status])).toEqual([
      ['past', 'wrapped_up'],
      ['running', 'active'],
      ['soon', 'active'],
      ['later', 'planning'],
    ])
    expect(rows[1]!.name).toEqual({ da: 'Kører', en: 'Running' })
    expect(rows[1]!.location).toEqual(items[1]!.location)
    expect(rows[2]!.schedule).toEqual({ type: 'always' })
    expect(rows[3]!.public).toBe(false)
    for (const row of rows) {
      expect(row.endsAt!.getTime()).toBeGreaterThanOrEqual(row.startsAt.getTime())
      expect(row.createdAt!.getTime()).toBeLessThanOrEqual(new Date(now).getTime())
    }
  })

  it('follows the status rule at the edges', () => {
    const at = (iso: string) => new Date(iso)
    const today = at('2027-03-01T00:00:00Z')
    expect(seedOperationStatus(at('2027-02-01T00:00:00Z'), at('2027-02-28T23:59:59Z'), today)).toBe('wrapped_up')
    expect(seedOperationStatus(today, today, today)).toBe('active')
    expect(seedOperationStatus(at('2027-03-31T00:00:00Z'), at('2027-04-01T00:00:00Z'), today)).toBe('active')
    expect(seedOperationStatus(at('2027-04-01T00:00:00Z'), at('2027-04-02T00:00:00Z'), today)).toBe('planning')
  })

  it('draws a sample venue layout that passes the maps schemas', async () => {
    const small = await operationRows({ seeds, config, now })
    const demo = await operationRows({ seeds, config, now, size: 'demo' })
    for (const [rows, stations] of [[small, 3], [demo, 6]] as const) {
      const layout = rows[0]!.venueLayout as OperationVenueLayout
      expect(planeFeatureCollectionSchema({ kinds: OPERATIONS_VENUE_KINDS }).safeParse(layout).success).toBe(true)
      expect(() => parseSeedPlaneLayout(layout, { kinds: OPERATIONS_SEED_KINDS })).not.toThrow()
      expect(layout.underlay).toBeNull()
      expect(layout.features.every(feature => feature.id.startsWith('demo-'))).toBe(true)
      expect(layout.features.every(feature => (OPERATIONS_VENUE_KINDS as readonly string[]).includes(feature.kind))).toBe(true)
      expect(layout.features.filter(feature => feature.kind === 'operations.station')).toHaveLength(stations)
    }
  })

  it('checks an app\'s venue layout and placement', async () => {
    const layout = {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', id: 'demo-bar', kind: 'operations.station', geometry: { type: 'Point', coordinates: [10, 10] }, properties: { taps: 8 } }],
    }
    const placement = { underlayMode: 'none', gridUnit: 'plane', gridSize: 5 }
    const items = [{ key: 'own', name: 'Own', startsIn: '+1d', days: 1, venueLayout: layout, venuePlacement: placement }]
    const [row] = await operationRows({ seeds, config: { ...config, modules: { operations: { items } } }, now })
    expect((row!.venueLayout as OperationVenueLayout).features[0]!.id).toBe('demo-bar')
    expect(row!.venuePlacement).toEqual({ georeference: null, underlayMode: 'none', underlayOpacity: null, gridUnit: 'plane', gridSize: 5 })

    const plan = (venueLayout: unknown) => planSeed({ seeds, config: { ...config, modules: { operations: { items: [{ ...items[0], venueLayout }] } } }, now })
    const feature = layout.features[0]!
    await expect(plan({ ...layout, features: [{ ...feature, id: 'bar' }] })).rejects.toThrow(/does not start with demo-/)
    await expect(plan({ ...layout, features: [{ ...feature, kind: 'shifts.post' }] })).rejects.toThrow(/not allowed/)
    await expect(plan({ ...layout, features: [{ ...feature, properties: { taps: -1 } }] })).rejects.toThrow(SeedMapsError)
    await expect(plan({ ...layout, features: [{ ...feature, geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] } }] })).rejects.toThrow(SeedMapsError)
    await expect(plan({ ...layout, underlay: { url: '/img.png', width: 10, height: 10 } })).rejects.toThrow(/underlay/)
  })

  it('refuses bad settings', () => {
    const parse = (items: unknown[]) => operationsSeedSettings.safeParse({ items }).success
    const base = { key: 'a', name: 'A', startsIn: '+1d', days: 1 }
    expect(parse([base])).toBe(true)
    expect(parse([base, base])).toBe(false)
    expect(parse([{ ...base, key: 'Not A Slug' }])).toBe(false)
    expect(parse([{ ...base, key: 'me' }])).toBe(true)
    expect(parse([{ ...base, startsIn: 'soon' }])).toBe(false)
    expect(parse([{ ...base, days: 0 }])).toBe(false)
    expect(parse([{ ...base, location: { radiusMeters: 10 } }])).toBe(false)
    expect(parse([{ ...base, location: { point: { lat: 100, lng: 0 } } }])).toBe(false)
  })

  it('is deterministic', async () => {
    const a = await planSeed({ seeds: [usersSeed, ...seeds], config, now, seed: 7 })
    const b = await planSeed({ seeds: [usersSeed, ...seeds], config, now, seed: 7 })
    expect(a.hash()).toBe(b.hash())
  })

  it('plans no wristbands without a users seed', async () => {
    const plan = await planSeed({ seeds, config, now })
    expect(plan.order).toEqual(['operations'])
    expect(plan.rows(schema.operationWristbands)).toEqual([])
  })

  it('hands out wristbands at the operations that have started', async () => {
    const items = [
      { key: 'past', name: 'Past', startsIn: '-2mo', days: 3 },
      { key: 'running', name: 'Running', startsIn: '-1d', days: 4 },
      { key: 'soon', name: 'Soon', startsIn: '+2w', days: 2 },
    ]
    const plan = await planSeed({ seeds: [usersSeed, ...seeds], config: { ...config, modules: { operations: { items } } }, now, size: 'demo' })
    const operations = plan.rows(schema.operations) as OperationRow[]
    const bands = plan.rows(schema.operationWristbands) as Array<typeof schema.operationWristbands.$inferInsert>
    const users = plan.rows(schema.users) as Array<{ id: number, email: string }>
    const admin = users.find(user => user.email.startsWith('admin@'))!
    const byOperation = new Map<string, typeof bands>()
    for (const band of bands) byOperation.set(band.operationId, [...byOperation.get(band.operationId) ?? [], band])
    expect([...byOperation.keys()].sort()).toEqual([operations[0]!.id, operations[1]!.id].sort())
    for (const [operationId, list] of byOperation) {
      const operation = operations.find(row => row.id === operationId)!
      expect(new Set(list!.map(band => band.number)).size).toBe(list!.length)
      const active = list!.filter(band => band.status === 'active')
      expect(new Set(active.map(band => band.userId)).size).toBe(active.length)
      for (const band of list!) {
        expect(band.id).toMatch(/^owb_seed_/)
        expect(band.numberHash).toBeNull()
        expect(band.nfcUidHash).toBeNull()
        expect(users.some(user => user.id === band.userId)).toBe(true)
        expect(OPERATION_WRISTBAND_SOURCES).toContain(band.source)
        if (band.nfcUid) expect(isOperationWristbandNfcUid(band.nfcUid)).toBe(true)
        expect(band.createdAt!.getTime()).toBeGreaterThanOrEqual(operation.startsAt.getTime())
        expect(band.createdAt!.getTime()).toBeLessThanOrEqual(new Date(now).getTime())
        expect(band.createdBy).toBe(band.source === 'self' ? band.userId : admin.id)
        if (band.status === 'active') {
          expect(band.revokedAt ?? null).toBeNull()
        }
        else {
          expect(band.revokedReason).toBe(band.status)
          expect(band.revokedBy).toBe(admin.id)
          expect(band.revokedAt!.getTime()).toBeGreaterThanOrEqual(band.createdAt!.getTime())
        }
      }
    }
    expect(bands.some(band => band.status !== 'active')).toBe(true)
  })

  it('takes the staff member from the users seed\'s personas when it has them', async () => {
    const withServices = { ...usersSeed, services: () => ({ personas: () => [{ key: 'boss', roles: ['admin'], user: { id: 900_000_001 } }] }) } as SeedDefinition
    const items = [{ key: 'running', name: 'Running', startsIn: '-1d', days: 4 }]
    const plan = await planSeed({ seeds: [withServices, ...seeds], config: { ...config, modules: { operations: { items } } }, now, size: 'demo' })
    const bands = plan.rows(schema.operationWristbands) as Array<typeof schema.operationWristbands.$inferInsert>
    expect(bands.filter(band => band.source !== 'self').every(band => band.createdBy === 900_000_001)).toBe(true)
  })
})
