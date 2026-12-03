import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { planeFeatureCollectionSchema } from '../../src/runtime/schemas'
import {
  MAPS_SEED_KINDS,
  SeedMapsError,
  parseSeedLocation,
  parseSeedPlacement,
  parseSeedPlaneLayout,
  samplePlaneLayout,
} from '../../src/runtime/seed'

const t = (text: Record<string, string>) => ({ da: text.da!, en: text.en! })
const kinds = { ...MAPS_SEED_KINDS, 'test.seat': { geometry: 'Point' as const, properties: z.object({ row: z.number().int().min(1) }) } }
const feature = { type: 'Feature', id: 'demo-seat', kind: 'test.seat', geometry: { type: 'Point', coordinates: [1, 1] }, properties: { row: 2 } }
const layout = (...features: unknown[]) => ({ type: 'FeatureCollection', features })

describe('maps seed helpers', () => {
  it('checks a location with the location schema', () => {
    expect(parseSeedLocation({ point: { lat: 1, lng: 2 }, radiusMeters: 50 })).toEqual({ point: { lat: 1, lng: 2 }, radiusMeters: 50 })
    expect(() => parseSeedLocation({ point: { lat: 91, lng: 2 } })).toThrow(SeedMapsError)
    const area = [{ lat: 0, lng: 0 }, { lat: 1, lng: 0 }, { lat: 1, lng: 1 }]
    expect(() => parseSeedLocation({ point: { lat: 1, lng: 2 }, radiusMeters: 50, area })).toThrow(/radius or an area/)
  })

  it('checks a placement', () => {
    expect(parseSeedPlacement({ underlayMode: 'none' })).toEqual({ underlayMode: 'none' })
    expect(() => parseSeedPlacement({ underlayMode: 'tiles' })).toThrow(SeedMapsError)
  })

  it('checks a layout as a saved one is checked, with demo- ids and no underlay', () => {
    expect(parseSeedPlaneLayout(layout(feature), { kinds }).features[0]!.properties).toEqual({ row: 2 })
    // Property defaults are filled, as validatePlaneLayout does.
    const label = { type: 'Feature', id: 'demo-label', kind: 'maps.label', geometry: { type: 'Point', coordinates: [0, 0] }, properties: {} }
    expect(parseSeedPlaneLayout(layout(label), { kinds }).features[0]!.properties).toEqual({ size: 'medium' })

    expect(() => parseSeedPlaneLayout(layout({ ...feature, id: 'seat' }), { kinds })).toThrow(/does not start with demo-/)
    expect(() => parseSeedPlaneLayout(layout({ ...feature, kind: 'other.kind' }), { kinds })).toThrow(/not allowed/)
    expect(() => parseSeedPlaneLayout(layout({ ...feature, properties: { row: 0 } }), { kinds })).toThrow(/properties\.row/)
    expect(() => parseSeedPlaneLayout(layout({ ...feature, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } }), { kinds })).toThrow(/geometry/)
    expect(() => parseSeedPlaneLayout(layout(feature, feature), { kinds })).toThrow(/used twice/)
    expect(() => parseSeedPlaneLayout({ ...layout(feature), underlay: { url: '/x.png', width: 1, height: 1 } }, { kinds })).toThrow(/underlay/)
  })

  it('gives a neutral sample layout of built-in kinds', () => {
    const { layout: sample, areas } = samplePlaneLayout({ t })
    expect(() => parseSeedPlaneLayout(sample, { kinds: MAPS_SEED_KINDS })).not.toThrow()
    expect(planeFeatureCollectionSchema({ kinds: Object.keys(MAPS_SEED_KINDS) }).safeParse(sample).success).toBe(true)
    expect(sample.features.every(item => item.kind.startsWith('maps.') && item.id.startsWith('demo-'))).toBe(true)
    expect(sample.crs).toBe('plane')
    expect(sample.underlay).toBeUndefined()
    expect(areas.map(area => area.id)).toEqual(['demo-area-a', 'demo-area-b'])
  })
})
