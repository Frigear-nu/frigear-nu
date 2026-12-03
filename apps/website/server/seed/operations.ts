// The operations of the seed (`modules.operations.items`), both invented: a summer festival about seven months ahead
// and a Christmas bar running now. Dates are offsets from the seed's `now`; locations sit on open farmland, near no real
// venue. `buildUpDays` / `teardownDays` are read by the shifts seed (shift days before and after the operation).
import { festivalPoint, festivalVenueLayout, festivalVenuePlacement } from './venue'

export const operationItems = [
  {
    key: 'festival',
    name: { da: 'Engvej Festival 2027', en: 'Engvej Festival 2027' },
    description: {
      da: 'Fire dage med musik på engen, to scener og to barer. Crewet bygger pladsen op ugen før og tager den ned igen bagefter.',
      en: 'Four days of music on the meadow, two stages and two bars. The crew builds the ground the week before and takes it down again afterwards.',
    },
    startsIn: '+7mo',
    days: 4,
    buildUpDays: 5,
    teardownDays: 2,
    location: {
      name: { da: 'Engvej Festivalplads', en: 'Engvej Festival Ground' },
      point: festivalPoint,
      radiusMeters: 400,
    },
    venueLayout: festivalVenueLayout,
    venuePlacement: festivalVenuePlacement,
    hostName: 'Engvej Festival',
  },
  {
    key: 'xmas',
    name: { da: 'Julebaren i Nissestalden', en: 'The Christmas Bar at Nissestalden' },
    description: {
      da: 'Gløgg, æbleskiver og varm kakao i en gammel stald. Åben fredag og lørdag aften i december.',
      en: 'Mulled wine, æbleskiver and hot chocolate in an old stable. Open Friday and Saturday evenings in December.',
    },
    startsIn: '-10d',
    days: 28,
    location: {
      name: { da: 'Nissestalden', en: 'Nissestalden' },
      point: { lat: 54.7741, lng: 11.3462 },
      radiusMeters: 80,
    },
    // The yearly season the bar opens in (late November until Christmas Eve). Operations' schedules have no weekday
    // rule, so "weekends only" lives in the description.
    schedule: {
      type: 'yearly',
      from: { month: 11, day: 20, time: '16:00' },
      to: { month: 12, day: 24, time: '02:00' },
      timezone: 'Europe/Copenhagen',
    },
  },
]
