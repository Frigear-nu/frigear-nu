// `@frigear-nu/maps/seed`: helpers for seeds that store a location or a plane layout (operations' venue layout, say).
// They check generated values with the same schemas the routes use, so demo data is data the app could have saved. Pure:
// zod and the built-in kinds' property schemas only, no database, no registry, no faker. Never names a real place: a
// location comes from the app's seed config or is left out.
import type { z } from 'zod'
import type { MapGeometryType, MapLocation, PlaneFeature, PlaneFeatureCollection, PlanePlacement, PlanePosition, Translated } from '../types'
import { mapLocationSchema, planeFeatureCollectionSchema, planePlacementSchema } from './schemas'
import { geometryTypesOf, validateGeometry } from './utils/geometry'
import areaProperties from './properties/area'
import labelProperties from './properties/label'
import lineProperties from './properties/line'
import markerProperties from './properties/marker'

/** Every feature id of a seeded layout starts with it, so demo features are told apart from drawn ones. */
export const SEED_FEATURE_ID_PREFIX = 'demo-'

/** What a seed knows of a feature kind: its geometries and its properties schema (the registry is not there). */
export type SeedFeatureKind = {
  geometry: MapGeometryType | readonly MapGeometryType[]
  /** The kind's properties schema (the default export of its `properties` file). */
  properties?: z.ZodType
}

/** The built-in kinds of `@frigear-nu/maps`, as registered by the module. */
export const MAPS_SEED_KINDS: Readonly<Record<string, SeedFeatureKind>> = {
  'maps.marker': { geometry: 'Point', properties: markerProperties },
  'maps.line': { geometry: 'LineString', properties: lineProperties },
  'maps.area': { geometry: 'Polygon', properties: areaProperties },
  'maps.label': { geometry: 'Point', properties: labelProperties },
}

/** A seeded location or layout that does not validate; `issues` lists every problem with its path. */
export class SeedMapsError extends Error {
  constructor(what: string, readonly issues: string[]) {
    super(`[maps seed] ${what} is not valid: ${issues.join('; ')}`)
    this.name = 'SeedMapsError'
  }
}

const issuesOf = (error: z.ZodError) => error.issues.map(issue => `${issue.path.join('.') || '(root)'}: ${issue.message}`)

/** An app's location (`{ point, radiusMeters? | area? }`), checked with `mapLocationSchema`. Throws `SeedMapsError`. */
export function parseSeedLocation(value: unknown): MapLocation {
  const parsed = mapLocationSchema.safeParse(value)
  if (!parsed.success) throw new SeedMapsError('The location', issuesOf(parsed.error))
  return parsed.data
}

/** An app's placement of a plane layout, checked with `planePlacementSchema`. Throws `SeedMapsError`. */
export function parseSeedPlacement(value: unknown): PlanePlacement {
  const parsed = planePlacementSchema.safeParse(value)
  if (!parsed.success) throw new SeedMapsError('The placement', issuesOf(parsed.error))
  return parsed.data
}

export type SeedPlaneLayoutOptions = {
  /** The kinds the layout may hold (`MAPS_SEED_KINDS` plus the owning module's own). Any other kind is refused. */
  kinds: Readonly<Record<string, SeedFeatureKind>>
}

/**
 * A plane layout, checked as `validatePlaneLayout` checks a saved one: `planeFeatureCollectionSchema` (unique ids, kinds
 * among `kinds`), each kind's geometries and properties schema (its defaults filled). On top: every feature id starts
 * with `demo-`, and there is no underlay, since a seed has no image to put under it. Throws `SeedMapsError`.
 */
export function parseSeedPlaneLayout(value: unknown, options: SeedPlaneLayoutOptions): PlaneFeatureCollection {
  const parsed = planeFeatureCollectionSchema({ kinds: Object.keys(options.kinds) }).safeParse(value)
  if (!parsed.success) throw new SeedMapsError('The layout', issuesOf(parsed.error))
  const issues: string[] = []
  if (parsed.data.underlay) issues.push('underlay: a seeded layout has no image under it')
  const features = parsed.data.features.map((feature, index) => {
    const path = `features.${index}`
    if (!feature.id.startsWith(SEED_FEATURE_ID_PREFIX)) issues.push(`${path}.id: "${feature.id}" does not start with ${SEED_FEATURE_ID_PREFIX}`)
    const kind = options.kinds[feature.kind]!
    const geometry = validateGeometry(feature.geometry, geometryTypesOf(kind.geometry))
    if (!geometry.ok) issues.push(`${path}.geometry: ${geometry.message}`)
    if (!kind.properties) return feature
    const properties = kind.properties.safeParse(feature.properties)
    if (!properties.success) {
      issues.push(...properties.error.issues.map(issue => `${path}.properties.${issue.path.join('.')}: ${issue.message}`))
      return feature
    }
    return { ...feature, properties: properties.data as Record<string, unknown> }
  })
  if (issues.length) throw new SeedMapsError('The layout', issues)
  return { ...parsed.data, features }
}

/** A closed rectangle ring from its lower left corner, in plane units. */
export function seedRectangle(x: number, y: number, width: number, height: number): PlanePosition[] {
  return [[x, y], [x + width, y], [x + width, y + height], [x, y + height], [x, y]]
}

export type SamplePlaneLayoutOptions = {
  /** `ctx.t` of the seed: a `{ da, en }` text in the app's languages. */
  t: (text: Record<string, string>) => Translated
}

/** The areas of {@link samplePlaneLayout}, so a module can place its own features inside them. */
export type SamplePlaneArea = { id: string, x: number, y: number, width: number, height: number }

/**
 * A neutral plane layout (200 × 120 units, no image, no place on the earth): two areas, a path between them, a label
 * at the entrance and a first aid marker. A module adds its own features inside `areas`, then checks the whole layout
 * with {@link parseSeedPlaneLayout}.
 */
export function samplePlaneLayout(options: SamplePlaneLayoutOptions): { layout: PlaneFeatureCollection, areas: SamplePlaneArea[] } {
  const { t } = options
  const areas: SamplePlaneArea[] = [
    { id: 'demo-area-a', x: 10, y: 50, width: 80, height: 60 },
    { id: 'demo-area-b', x: 110, y: 50, width: 80, height: 60 },
  ]
  const features: PlaneFeature[] = [
    ...areas.map((area, index): PlaneFeature => ({
      type: 'Feature',
      id: area.id,
      kind: 'maps.area',
      geometry: { type: 'Polygon', coordinates: [seedRectangle(area.x, area.y, area.width, area.height)] },
      properties: { color: index === 0 ? 'primary' : 'info' },
      label: t({ da: `Område ${'AB'[index]}`, en: `Area ${'AB'[index]}` }),
    })),
    {
      type: 'Feature',
      id: 'demo-path',
      kind: 'maps.line',
      geometry: { type: 'LineString', coordinates: [[100, 10], [100, 40], [50, 45], [150, 45]] },
      properties: {},
      label: t({ da: 'Gangsti', en: 'Path' }),
    },
    {
      type: 'Feature',
      id: 'demo-entrance',
      kind: 'maps.label',
      geometry: { type: 'Point', coordinates: [100, 5] },
      properties: { size: 'large' },
      label: t({ da: 'Indgang', en: 'Entrance' }),
    },
    {
      type: 'Feature',
      id: 'demo-first-aid',
      kind: 'maps.marker',
      geometry: { type: 'Point', coordinates: [180, 20] },
      properties: { description: t({ da: 'Førstehjælp', en: 'First aid' }) },
      label: t({ da: 'Førstehjælp', en: 'First aid' }),
    },
  ]
  return { layout: { type: 'FeatureCollection', crs: 'plane', extent: { width: 200, height: 120 }, features }, areas }
}
