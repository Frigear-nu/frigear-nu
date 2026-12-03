import type { Faker, LocaleDefinition } from '@faker-js/faker'
import { faker as fakerDa } from '@faker-js/faker/locale/da'
import { faker as fakerEn } from '@faker-js/faker/locale/en'
import type { SeedFaker, SeedRandom } from './types'

/**
 * A synchronous 128-bit hash of a string (cyrb128), as four unsigned 32-bit words. Not cryptographic: it only has to
 * spread seed ids and RNG seeds evenly, the same on Node and Workers, without Web Crypto's async API.
 */
export function seedHashWords(input: string): [number, number, number, number] {
  let h1 = 1779033703
  let h2 = 3144134277
  let h3 = 1013904242
  let h4 = 2773480762
  for (let index = 0; index < input.length; index++) {
    const code = input.charCodeAt(index)
    h1 = h2 ^ Math.imul(h1 ^ code, 597399067)
    h2 = h3 ^ Math.imul(h2 ^ code, 2869860233)
    h3 = h4 ^ Math.imul(h3 ^ code, 951274213)
    h4 = h1 ^ Math.imul(h4 ^ code, 2716044179)
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067)
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233)
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213)
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179)
  h1 ^= h2 ^ h3 ^ h4
  h2 ^= h1
  h3 ^= h1
  h4 ^= h1
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0]
}

/** {@link seedHashWords} as 32 lowercase hex characters. */
export function seedHash(input: string): string {
  return seedHashWords(input).map(word => word.toString(16).padStart(8, '0')).join('')
}

/** sfc32: a small, fast, seedable PRNG with a 128-bit state. */
function sfc32(a: number, b: number, c: number, d: number): () => number {
  return () => {
    a >>>= 0
    b >>>= 0
    c >>>= 0
    d >>>= 0
    let t = (a + b) | 0
    a = b ^ (b >>> 9)
    b = (c + (c << 3)) | 0
    c = (c << 21) | (c >>> 11)
    d = (d + 1) | 0
    t = (t + d) | 0
    c = (c + t) | 0
    return (t >>> 0) / 4294967296
  }
}

/** A {@link SeedRandom} seeded from `key` (the run's seed plus the module name). */
export function createSeedRandom(key: string): SeedRandom {
  const next = sfc32(...seedHashWords(key))
  // Warm up, so similar keys diverge.
  for (let index = 0; index < 12; index++) next()

  const int = (min: number, max: number) => {
    const low = Math.ceil(Math.min(min, max))
    const high = Math.floor(Math.max(min, max))
    return low + Math.floor(next() * (high - low + 1))
  }
  const pick = <T>(values: readonly T[]): T => {
    if (!values.length) throw new Error('[@frigear-nu/module-kit] seed: rng.pick() on an empty list.')
    return values[Math.floor(next() * values.length)]!
  }
  const shuffle = <T>(values: readonly T[]): T[] => {
    const copy = [...values]
    for (let index = copy.length - 1; index > 0; index--) {
      const other = Math.floor(next() * (index + 1))
      ;[copy[index], copy[other]] = [copy[other]!, copy[index]!]
    }
    return copy
  }
  return {
    next,
    int,
    float: (min, max) => min + next() * (max - min),
    chance: p => next() < p,
    pick,
    pickMany: (values, count) => shuffle(values).slice(0, Math.max(0, count)),
    weighted: <T extends string>(weights: Record<T, number> | ReadonlyArray<readonly [T, number]>): T => {
      const entries = (Array.isArray(weights) ? weights : Object.entries(weights)) as Array<readonly [T, number]>
      const total = entries.reduce((sum, [, weight]) => sum + Math.max(0, weight), 0)
      if (!(total > 0)) throw new Error('[@frigear-nu/module-kit] seed: rng.weighted() needs a positive weight.')
      let roll = next() * total
      for (const [value, weight] of entries) {
        roll -= Math.max(0, weight)
        if (roll < 0) return value
      }
      return entries[entries.length - 1]![0]
    },
    shuffle,
  }
}

// Only the locale subpaths are imported: the package index pulls in every locale, and Nitro would bundle them all.
// Each subpath exports a ready instance whose merged definitions are da/en over en over base, so new instances are
// built from those definitions with the class of the instance itself.
const FakerClass = fakerDa.constructor as typeof Faker
const definitions: Record<'da' | 'en', LocaleDefinition> = {
  da: fakerDa.rawDefinitions,
  en: fakerEn.rawDefinitions,
}

const makeFaker = (locale: 'da' | 'en', key: string, now: Date): Faker => {
  const faker = new FakerClass({ locale: definitions[locale] })
  faker.seed(seedHashWords(key)[0])
  faker.setDefaultRefDate(now)
  return faker
}

/** A {@link SeedFaker}: the main instance for `locale` (`da`, otherwise `en`), plus `da` and `en`, each seeded from `key`. */
export function createSeedFaker(key: string, locale: string, now: Date): SeedFaker {
  const instances = {
    da: makeFaker('da', `${key}:da`, now),
    en: makeFaker('en', `${key}:en`, now),
  }
  const main = (locale === 'da' ? instances.da : instances.en) as SeedFaker
  // The main instance is one of the two, so its calls and theirs share one sequence.
  return Object.assign(main, instances)
}
