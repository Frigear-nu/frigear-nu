// `@frigear-nu/module-kit/seed`: generated example data. A module ships a `defineSeed()` file and registers it with
// `registerSeed` (`@frigear-nu/module-kit/utils`); the app tunes it in `server/seed.config.ts` (`defineSeedConfig`).
// Imported only by seed code, which only dev and preview builds contain, so faker never reaches a production bundle.
import type { z } from 'zod'
import type { SQL, Table } from 'drizzle-orm'
import type { SeedConfig, SeedDefinition, SeedMarks, SeedTableMatch } from './types'

/** Declares a module's seed: the default export of the file passed to `registerSeed`. */
export function defineSeed<TSettings extends z.ZodType = z.ZodType<Record<string, unknown>>>(definition: SeedDefinition<TSettings>): SeedDefinition<TSettings> {
  return definition
}

/** A typed `cleanup.match` / `cleanup.also` entry: the rows of `table` that `where` selects. */
export function matchSeedRows<TTable extends Table>(table: TTable, where: (table: TTable, seed: SeedMarks) => SQL): SeedTableMatch<TTable> {
  return { table, where }
}

/** Declares the app's seed settings: the default export of `server/seed.config.ts`. Content only, no secrets. */
export function defineSeedConfig(config: SeedConfig): SeedConfig {
  return config
}

export * from './types'
export * from './random'
export * from './resolve'
export * from './plan'
export * from './validate'
export * from './write'
export * from './guards'
export {
  SEED_ID_BASE,
  SEED_ID_RANGE,
  SEED_ID_MARGIN,
  SEED_ID_MARKER,
  SEED_MAX_PARAMS,
  isSeedIntId,
  isSeedTextId,
  markedCondition,
  insertChunkSize,
  tableShape,
} from './tables'
export type { TableShape } from './tables'
