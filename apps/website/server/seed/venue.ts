// The venue of the fictional Engvej Festival: a plane layout (metres, origin at the lower left corner) of an invented
// festival ground, placed on open farmland that no real venue uses. Every name here is made up. Feature ids start with
// `demo-` (the seed's marker), and the stations are `demo-station-<n>`, one per festival team in the order of
// `teams.perOperation.festival` (the shifts seed gives the n-th team the n-th station).
const rectangle = (x: number, y: number, width: number, height: number) =>
  [[x, y], [x + width, y], [x + width, y + height], [x, y + height], [x, y]]

/** Where the festival ground lies: on fields, away from any town or named place. */
export const festivalPoint = { lat: 54.7932, lng: 11.2741 }

export const festivalVenueLayout = {
  type: 'FeatureCollection',
  crs: 'plane',
  extent: { width: 320, height: 220 },
  features: [
    {
      type: 'Feature',
      id: 'demo-ground',
      kind: 'maps.area',
      geometry: { type: 'Polygon', coordinates: [rectangle(10, 10, 300, 200)] },
      properties: { color: 'neutral' },
      label: { da: 'Festivalpladsen', en: 'Festival ground' },
    },
    {
      type: 'Feature',
      id: 'demo-stage-meadow',
      kind: 'maps.area',
      geometry: { type: 'Polygon', coordinates: [rectangle(40, 140, 90, 50)] },
      properties: { color: 'primary', description: { da: 'Hovedscenen ude på engen.', en: 'The main stage, out on the meadow.' } },
      label: { da: 'Engscenen', en: 'Meadow Stage' },
    },
    {
      type: 'Feature',
      id: 'demo-stage-barn',
      kind: 'maps.area',
      geometry: { type: 'Polygon', coordinates: [rectangle(200, 140, 70, 40)] },
      properties: { color: 'info', description: { da: 'Den lille scene i den gamle lade.', en: 'The small stage in the old barn.' } },
      label: { da: 'Ladescenen', en: 'Barn Stage' },
    },
    {
      type: 'Feature',
      id: 'demo-camp',
      kind: 'maps.area',
      geometry: { type: 'Polygon', coordinates: [rectangle(20, 20, 120, 60)] },
      properties: { color: 'success' },
      label: { da: 'Campingområde', en: 'Campsite' },
    },
    {
      type: 'Feature',
      id: 'demo-crew-area',
      kind: 'maps.area',
      geometry: { type: 'Polygon', coordinates: [rectangle(240, 20, 60, 40)] },
      properties: { color: 'warning', description: { da: 'Kun for crew.', en: 'Crew only.' } },
      label: { da: 'Crewområde', en: 'Crew area' },
    },
    {
      type: 'Feature',
      id: 'demo-main-path',
      kind: 'maps.line',
      geometry: { type: 'LineString', coordinates: [[160, 10], [160, 110], [85, 130], [235, 130]] },
      properties: {},
      label: { da: 'Hovedstien', en: 'Main path' },
    },
    {
      type: 'Feature',
      id: 'demo-entrance',
      kind: 'maps.label',
      geometry: { type: 'Point', coordinates: [160, 14] },
      properties: { size: 'large' },
      label: { da: 'Indgang', en: 'Entrance' },
    },
    {
      type: 'Feature',
      id: 'demo-first-aid',
      kind: 'maps.marker',
      geometry: { type: 'Point', coordinates: [180, 60] },
      properties: { description: { da: 'Førstehjælp, åbent hele døgnet.', en: 'First aid, open day and night.' } },
      label: { da: 'Førstehjælp', en: 'First aid' },
    },
    {
      type: 'Feature',
      id: 'demo-station-1',
      kind: 'operations.station',
      geometry: { type: 'Polygon', coordinates: [rectangle(100, 115, 16, 8)] },
      properties: { taps: 8, description: { da: 'Baren nord for hovedstien.', en: 'The bar north of the main path.' } },
      label: { da: 'Bar Nord', en: 'Bar Nord' },
    },
    {
      type: 'Feature',
      id: 'demo-station-2',
      kind: 'operations.station',
      geometry: { type: 'Polygon', coordinates: [rectangle(170, 90, 16, 8)] },
      properties: { taps: 6, description: { da: 'Baren syd for hovedstien.', en: 'The bar south of the main path.' } },
      label: { da: 'Bar Syd', en: 'Bar Syd' },
    },
    {
      type: 'Feature',
      id: 'demo-station-3',
      kind: 'operations.station',
      geometry: { type: 'Point', coordinates: [250, 70] },
      properties: { taps: 0, description: { da: 'Her henter runners varer til barerne.', en: 'Runners collect stock for the bars here.' } },
      label: { da: 'Runnerdepot', en: 'Runner depot' },
    },
    {
      type: 'Feature',
      id: 'demo-station-4',
      kind: 'operations.station',
      geometry: { type: 'Point', coordinates: [285, 30] },
      properties: { taps: 0, description: { da: 'Værktøj og materialer til opbygning.', en: 'Tools and materials for the build.' } },
      label: { da: 'Byggepladsen', en: 'Build yard' },
    },
    {
      type: 'Feature',
      id: 'demo-container-1',
      kind: 'operations.container',
      geometry: { type: 'Point', coordinates: [262, 40] },
      properties: { number: 'K1', cooled: true, contents: { da: 'Fadøl og sodavand', en: 'Draught beer and soft drinks' } },
      label: { da: 'Kølecontainer', en: 'Cold container' },
    },
    {
      type: 'Feature',
      id: 'demo-container-2',
      kind: 'operations.container',
      geometry: { type: 'Point', coordinates: [278, 40] },
      properties: { number: 'K2', cooled: false, contents: { da: 'Krus, bægre og servietter', en: 'Mugs, cups and napkins' } },
      label: { da: 'Lagercontainer', en: 'Storage container' },
    },
  ],
}

/** The layout on the map: one plane unit is a metre, with the map tiles under it. */
export const festivalVenuePlacement = {
  georeference: { origin: festivalPoint, rotation: 0, metersPerUnit: 1 },
  underlayMode: 'tiles',
  underlayOpacity: 0.6,
}
