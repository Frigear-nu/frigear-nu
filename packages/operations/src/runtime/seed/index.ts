// `@frigear-nu/operations/seed`: the settings and pure helpers of the operations seed (`runtime/server/seed.ts`), for
// the app's seed config and for later seeds (shifts, crew) that find the demo operations again. No database, no Nitro,
// no faker import. The package ships neutral fallbacks only: it never names an organisation, a venue or a real place.
import { z } from 'zod'
import { scheduleSchema } from '@frigear-nu/module-kit/schedule'
import { MAPS_SEED_KINDS, parseSeedLocation, parseSeedPlacement, parseSeedPlaneLayout, samplePlaneLayout, seedRectangle } from '@frigear-nu/maps/seed'
import type { SeedFeatureKind } from '@frigear-nu/maps/seed'
import type { PlaneFeature, PlaneFeatureCollection } from '@frigear-nu/maps/utils'
import type { OperationLocation, OperationStatus, OperationVenueLayout, OperationVenuePlacement, Translated } from '../../types'
import { operationLocationSchema } from '../server/utils/operations-schemas'
import { OPERATION_SLUG_PATTERN, isValidOperationSlug } from '../utils/slug'
import { OPERATIONS_CONTAINER_KIND, OPERATIONS_STATION_KIND } from '../utils/venue'
import stationProperties from '../maps/station'
import containerProperties from '../maps/container'

/** Every seeded operation's slug is `demo-<key>`: later seeds find an item's row by it. */
export const SEED_OPERATION_SLUG_PREFIX = 'demo-'

/** The slug of the seeded operation of an item key. */
export const seedOperationSlug = (key: string): string => `${SEED_OPERATION_SLUG_PREFIX}${key}`

/** The item key of a seeded operation's slug, or `undefined` for an operation the seed did not make. */
export const seedOperationKey = (slug: string): string | undefined =>
  slug.startsWith(SEED_OPERATION_SLUG_PREFIX) ? slug.slice(SEED_OPERATION_SLUG_PREFIX.length) : undefined

/** A future operation starting within this many days is `active` (sign-ups open); one further out is `planning`. */
export const SEED_ACTIVE_WITHIN_DAYS = 30

const DAY = 86_400_000

/**
 * The status an operation has at `now`: over (`endsAt` before `now`) is `wrapped_up`, running is `active`, starting
 * within {@link SEED_ACTIVE_WITHIN_DAYS} is `active`, later is `planning`.
 */
export function seedOperationStatus(startsAt: Date, endsAt: Date, now: Date): OperationStatus {
  if (endsAt.getTime() < now.getTime()) return 'wrapped_up'
  if (startsAt.getTime() <= now.getTime()) return 'active'
  return startsAt.getTime() - now.getTime() <= SEED_ACTIVE_WITHIN_DAYS * DAY ? 'active' : 'planning'
}

const translated = z.union([z.string().trim().min(1), z.record(z.string(), z.string().trim().min(1))])
/** `ctx.at` offsets: `'+7mo'`, `'-10d'`, `'+2w'`, or a number of days. */
const offset = z.union([z.string().regex(/^[+-]?\d+(?:min|mo|[ywdh])$/, 'Use an offset such as +7mo, -10d or +2w.'), z.number()])

/**
 * One operation of the app's seed config (`modules.operations.items`). Keys this schema does not name (`buildUpDays`,
 * say) are kept for the seeds that read them.
 */
export const operationSeedItemSchema = z.object({
  /** Short and stable: the slug is `demo-<key>`, and other seeds refer to the item by it. */
  key: z.string().regex(OPERATION_SLUG_PATTERN, 'Use lowercase letters, numbers and dashes.').max(60),
  name: translated,
  description: translated.optional(),
  /** When it starts, from the seed's `now`. */
  startsIn: offset,
  /** How long it runs: `endsAt` is `startsAt` plus this many days. */
  days: z.number().int().min(1).max(366),
  /** Where it takes place, checked like a saved one (`operationLocationSchema`). Left out unless the app gives one. */
  location: operationLocationSchema.optional(),
  /** `'sample'` for the neutral sample layout with stations and containers, or a layout of the app. */
  venueLayout: z.union([z.literal('sample'), z.record(z.string(), z.unknown())]).optional(),
  /** How the layout is placed on the map (`planePlacementSchema`). */
  venuePlacement: z.record(z.string(), z.unknown()).optional(),
  schedule: scheduleSchema.optional(),
  public: z.boolean().default(true),
  hostName: z.string().trim().min(1).max(200).optional(),
  hostUrl: z.url({ protocol: /^https?$/ }).max(500).optional(),
}).loose()

export type OperationSeedItem = z.output<typeof operationSeedItemSchema>

const counts = z.object({ small: z.number().int().min(0), demo: z.number().int().min(0) })

/** The settings of the operations seed: `modules.operations` in the app's seed config. */
export const operationsSeedSettings = z.object({
  /** The operations to make. Without them: the neutral {@link NEUTRAL_OPERATION_ITEMS}. */
  items: z.array(operationSeedItemSchema).min(1).optional(),
  /** Stations in the sample venue layout. */
  stations: counts.default({ small: 3, demo: 6 }),
  /** Wristbands per operation that has started, when users are seeded too. */
  wristbands: counts.default({ small: 4, demo: 15 }),
}).superRefine((settings, ctx) => {
  const seen = new Set<string>()
  settings.items?.forEach((item, index) => {
    if (seen.has(item.key)) ctx.addIssue({ code: 'custom', message: `The key "${item.key}" is used twice.`, path: ['items', index, 'key'] })
    seen.add(item.key)
    if (!isValidOperationSlug(seedOperationSlug(item.key))) {
      ctx.addIssue({ code: 'custom', message: `"${seedOperationSlug(item.key)}" is not a valid slug.`, path: ['items', index, 'key'] })
    }
  })
})

export type OperationsSeedSettings = z.output<typeof operationsSeedSettings>

/**
 * The fallback when the app configures no items: one operation running now (with the sample venue layout) and one in
 * a couple of months. No location, no host.
 */
export const NEUTRAL_OPERATION_ITEMS: readonly OperationSeedItem[] = [
  { key: 'operation-1', name: { da: 'Operation 1', en: 'Operation 1' }, startsIn: '-2d', days: 5, venueLayout: 'sample', public: true },
  { key: 'operation-2', name: { da: 'Operation 2', en: 'Operation 2' }, startsIn: '+2mo', days: 3, public: true },
]

/** What a venue layout of operations may hold, as the seed checks it: the built-in kinds, stations and containers. */
export const OPERATIONS_SEED_KINDS: Readonly<Record<string, SeedFeatureKind>> = {
  ...MAPS_SEED_KINDS,
  [OPERATIONS_STATION_KIND]: { geometry: ['Point', 'Polygon'], properties: stationProperties },
  [OPERATIONS_CONTAINER_KIND]: { geometry: ['Point', 'Polygon'], properties: containerProperties },
}

/**
 * The location of an item: already checked by {@link operationSeedItemSchema}, and its point, radius or area again by
 * the maps schema the location picker saves with.
 */
export function seedOperationLocation(location: OperationLocation | undefined): OperationLocation | null {
  if (!location) return null
  if (location.point) parseSeedLocation({ point: location.point, radiusMeters: location.radiusMeters, area: location.area })
  return location
}

/** A layout as operations stores it (`saveOperationVenueLayout`): no underlay, `crs` only when it is `geo`. */
function storedLayout(layout: PlaneFeatureCollection): OperationVenueLayout {
  return {
    type: 'FeatureCollection',
    ...(layout.crs === 'geo' ? { crs: 'geo' as const } : {}),
    features: layout.features as OperationVenueLayout['features'],
    extent: layout.extent ?? null,
    underlay: null,
  }
}

export type SeedVenueOptions = {
  t: (text: Record<string, string>) => Translated
  /** How many stations the sample layout holds. */
  stations: number
  /** `ctx.rng.chance`: which sample containers are cooled. */
  chance: (p: number) => boolean
}

/**
 * The neutral sample venue layout: the maps sample (two areas, a path, an entrance, first aid) with `stations` bars
 * spread over the areas and a container behind each area. Checked with {@link parseSeedPlaneLayout}.
 */
export function sampleOperationVenueLayout(options: SeedVenueOptions): OperationVenueLayout {
  const { layout, areas } = samplePlaneLayout({ t: options.t })
  const features: PlaneFeature[] = [...layout.features]
  for (let index = 0; index < options.stations; index++) {
    const area = areas[index % areas.length]!
    const slot = Math.floor(index / areas.length)
    const perArea = Math.ceil(options.stations / areas.length)
    const x = area.x + (area.width / (perArea + 1)) * (slot + 1)
    const number = index + 1
    features.push({
      type: 'Feature',
      id: `demo-station-${number}`,
      kind: OPERATIONS_STATION_KIND,
      // Every other station is drawn as a counter (a polygon), the rest as a point.
      geometry: index % 2
        ? { type: 'Polygon', coordinates: [seedRectangle(Math.round(x) - 4, area.y + 20, 8, 6)] }
        : { type: 'Point', coordinates: [Math.round(x), area.y + 23] },
      properties: { taps: 4 + (index % 3) * 2 },
      label: options.t({ da: `Station ${number}`, en: `Station ${number}` }),
    })
  }
  areas.forEach((area, index) => {
    features.push({
      type: 'Feature',
      id: `demo-container-${index + 1}`,
      kind: OPERATIONS_CONTAINER_KIND,
      geometry: { type: 'Point', coordinates: [area.x + area.width / 2, area.y + area.height - 8] },
      properties: { number: `C${index + 1}`, cooled: options.chance(0.5), contents: options.t({ da: 'Lager', en: 'Storage' }) },
      label: options.t({ da: `Container ${index + 1}`, en: `Container ${index + 1}` }),
    })
  })
  return storedLayout(parseSeedPlaneLayout({ ...layout, features }, { kinds: OPERATIONS_SEED_KINDS }))
}

/** An app's venue layout, checked like a saved one (kinds, geometries, properties) plus the seed's `demo-` ids. */
export function seedOperationVenueLayout(value: Record<string, unknown>): OperationVenueLayout {
  return storedLayout(parseSeedPlaneLayout(value, { kinds: OPERATIONS_SEED_KINDS }))
}

/** An app's venue placement, checked with `planePlacementSchema` and stored as the placement route stores it. */
export function seedOperationVenuePlacement(value: Record<string, unknown>): OperationVenuePlacement {
  const placement = parseSeedPlacement(value)
  return {
    georeference: placement.georeference ?? null,
    underlayMode: placement.underlayMode ?? null,
    underlayOpacity: placement.underlayOpacity ?? null,
    gridUnit: placement.gridUnit ?? null,
    gridSize: placement.gridSize ?? null,
  }
}
