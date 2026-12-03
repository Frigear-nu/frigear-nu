import type { Faker } from '@faker-js/faker'
import type { InferInsertModel, SQL, Table } from 'drizzle-orm'
import type { z } from 'zod'

/** How much data a run plans: `small` for CI (about 15 users), `demo` for a preview (about 60 users). */
export type SeedSize = 'small' | 'demo'

/** A row as a module plans it: drizzle property names (`userId`, not `user_id`) to values. */
export type SeedRow = Record<string, unknown>

/** A column value `ctx.row()` accepts: a `Date` also goes into number and text columns (epoch ms, ISO string). */
export type SeedValue<V> = [Extract<V, number | string | bigint>] extends [never] ? V : V | Date

/** The values `ctx.row()` takes for a table. */
export type SeedInsert<TTable extends Table> = { [K in keyof InferInsertModel<TTable>]: SeedValue<InferInsertModel<TTable>[K]> }

/**
 * Helpers that modules hand to each other through `ctx.services`, under the providing module's name. A module that
 * provides some declares their types by augmenting this interface:
 *
 *     declare module '@frigear-nu/module-kit/seed' {
 *       interface SeedServices { auth: { passwordHash: () => Promise<string> } }
 *     }
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface SeedServices {}

/** A fixed login the app wants seeded (`defineSeedConfig({ personas })`). The users seed reads these. */
export interface SeedPersona {
  /** A stable key (`admin`, `coordinator`), also the persona's default email local part. */
  key: string
  /** The display name. Unset: generated. */
  name?: string
  /** Global roles. */
  roles?: string[]
  /** Anything else a module's seed reads from a persona (`team`, `teamRole`). */
  [key: string]: unknown
}

/** Undialable phone numbers: `+45 0x xx xx xx` for `{ prefix: '+45', undialable: '0' }`. */
export interface SeedPhoneConfig {
  /** The country calling code, `+` and 1 to 3 digits. */
  prefix: string
  /** The leading national digits that no real number has in that country (Danish numbers never start with `0`). */
  undialable: string
  /** National digits in total, `undialable` included. Default 8. */
  digits?: number
  /** A pattern every generated number must match, such as the users module's `USER_PHONE_PATTERN`. */
  pattern?: RegExp
}

/** The app's seed settings: the default export of `server/seed.config.ts`, through `defineSeedConfig`. */
export interface SeedConfig {
  /** The app's content locales. `ctx.t()` returns `{ da, en }` for several, a plain string for one. Default `['en']`. */
  locales?: string[]
  /** The default size. Default `small`. */
  size?: SeedSize
  /** Fixed logins, all sharing the one seed password. */
  personas?: SeedPersona[]
  /** Phone numbers. Unset: `ctx.phone()` throws, since a package has no country to pick. */
  phone?: SeedPhoneConfig
  /** The domain of every seeded email. Default `example.test`; only reserved domains are accepted. */
  emailDomain?: string
  /** Settings per module, by seed name, parsed with each module's own `settings` schema. */
  modules?: Record<string, unknown>
}

/** A lookup over the rows planned so far for one table. */
export interface SeedRefs<TRow extends SeedRow = SeedRow> {
  /** Every row, in planning order. */
  all: () => TRow[]
  /** The rows matching `filter` (equal values, or a predicate). */
  where: (filter?: Partial<TRow> | ((row: TRow) => boolean)) => TRow[]
  /** The first matching row, or `undefined`. */
  first: (filter?: Partial<TRow> | ((row: TRow) => boolean)) => TRow | undefined
  /** A random matching row (the calling module's RNG); throws when none matches. */
  pick: (filter?: Partial<TRow> | ((row: TRow) => boolean)) => TRow
  /** The row with this `id`; throws when there is none. */
  byId: (id: unknown) => TRow
  /** How many rows there are. */
  count: () => number
}

/** `ctx.refs(table)`, also reachable as `ctx.refs.<table>` by drizzle export or SQL name (untyped). */
export type SeedRefsAccessor = (<TTable extends Table>(table: TTable) => SeedRefs<InferInsertModel<TTable>>)
  & Record<string, SeedRefs>

/** A seeded random source, separate from faker so faker calls never shift it. */
export interface SeedRandom {
  /** A float in `[0, 1)`. */
  next: () => number
  /** An integer in `[min, max]`. */
  int: (min: number, max: number) => number
  /** A float in `[min, max)`. */
  float: (min: number, max: number) => number
  /** True with probability `p`. */
  chance: (p: number) => boolean
  /** One element; throws on an empty list. */
  pick: <T>(values: readonly T[]) => T
  /** `count` distinct elements (all of them when there are fewer). */
  pickMany: <T>(values: readonly T[], count: number) => T[]
  /** A value by weight: `weighted({ approved: 8, applied: 2 })` or `weighted([[value, weight], ...])`. */
  weighted: <T extends string>(weights: Record<T, number> | ReadonlyArray<readonly [T, number]>) => T
  /** A shuffled copy. */
  shuffle: <T>(values: readonly T[]) => T[]
}

/** A faker for the app's first locale, with `da` and `en` instances next to it. All seeded per module. */
export type SeedFaker = Faker & { da: Faker, en: Faker }

/** An offset from `ctx.now`: `'+7d'`, `'-10d'`, `'+3h'`, `'+30min'`, `'+2w'`, `'+7mo'`, `'+1y'`, or days as a number. */
export type SeedOffset = string | number

/** What `plan()` gets. One per module, so its RNG, faker and ids are its own. */
export interface SeedContext<TSettings = unknown> {
  /** The module's seed name. */
  module: string
  /** The run's seed number. */
  seed: number
  /** The run's size. */
  size: SeedSize
  /** The app's seed settings. */
  config: Readonly<SeedConfig>
  /** The app's settings for this module, parsed with the module's `settings` schema. */
  settings: TSettings
  /** The app's locales; the first is the main one. */
  locales: readonly string[]
  /**
   * Queues a row of one of the module's `tables` and returns it. Dates are converted to what the column stores
   * (a `Date` for timestamp columns, epoch milliseconds for plain integers, an ISO string for text).
   */
  row: <TTable extends Table>(table: TTable, values: SeedInsert<TTable>) => InferInsertModel<TTable>
  /**
   * Fills columns on another module's rows of `table` (an extension column, such as auth's `users.password`): `fn`
   * runs for every row planned so far and every row planned later, and its result is merged into the row.
   */
  decorate: <TTable extends Table>(table: TTable, fn: (row: InferInsertModel<TTable>) => Partial<InferInsertModel<TTable>> | undefined) => void
  /** Lookups over rows planned earlier: `ctx.refs(schema.teams).pick({ kind: 'bar' })`. */
  refs: SeedRefsAccessor
  /** The module's random source. */
  rng: SeedRandom
  /** The module's faker (seeded, reference date `now`). Use `ctx.faker.da` / `ctx.faker.en` for names and addresses. */
  faker: SeedFaker
  /** A seed record id: `<prefix>_seed_<24 hex>`, the same for the same seed, module and call order. */
  id: (prefix: string) => string
  /** A user id from the reserved range (900 000 000 and up). */
  userId: () => number
  /** An integer id from the reserved range for another table with an integer primary key. */
  intId: (table: Table) => number
  /** The time anchor: the run's `now`, by default today at 00:00 UTC. */
  now: Date
  /** `now` (or `from`) moved by `offset`. */
  at: (offset: SeedOffset, from?: Date) => Date
  /** Every day from `from` to `to` (both included), at 00:00 UTC. */
  days: (from: Date, to: Date) => Date[]
  /** A date as epoch seconds or milliseconds, for JSON values; columns are converted by `row()` already. */
  epoch: (date: Date, unit?: 's' | 'ms') => number
  /** `{ da, en }` for the app's locales, or a plain string when it has one. */
  t: (text: Record<string, string>) => string | Record<string, string>
  /** A unique, reserved-domain email for a name: `jens.oestergaard@example.test`, then `.2`, `.3`. */
  email: (name: string) => string
  /** An undialable phone number (`SeedConfig.phone`). */
  phone: () => string
  /** Picks a number by size: `ctx.count({ small: 15, demo: 60 })`. */
  count: (counts: Record<SeedSize, number>) => number
  /** Records a login for the report (emails only, never a password). */
  login: (key: string, email: string) => void
  /** Helpers other modules provide (`ctx.services.auth.passwordHash()`). */
  services: SeedServices
  /**
   * Whether this run writes `module`'s rows. Each step re-plans every module, so a module can skip costly work (a
   * password hash) unless its rows are written: `ctx.isWriting('users')`. True in a plan without a write step.
   */
  isWriting: (module: string) => boolean
}

/** A condition builder for seed rows, passed to `cleanup` callbacks. */
export interface SeedMarks {
  /**
   * The column holds a seed value: a text id with the `_seed_` marker, or an integer in the reserved range. Binds no
   * list, so it stays under D1's parameter limit for any number of rows.
   */
  marked: (column: unknown) => SQL
}

/** Rows of `table` matched by `where`. Build one with `matchSeedRows(table, where)` to get `table` typed. */
export interface SeedTableMatch<TTable extends Table = Table> {
  table: TTable
  // A method, so a match of a concrete table fits a list of `SeedTableMatch`.
  where(table: TTable, seed: SeedMarks): SQL
}

/** Errors a `validate` hook returns (or throws). */
export type SeedValidateResult = string[] | undefined | Promise<string[] | undefined>

/** A module's seed: the default export of the file passed to `registerSeed`. */
export interface SeedDefinition<TSettings extends z.ZodType = z.ZodType> {
  /** The seed name, usually the module name without scope (`shifts`). */
  name: string
  /** Seeds that must run first. A seed whose hard dependency is not installed is skipped, with a log line. */
  dependsOn?: string[]
  /** Which of `dependsOn` may be missing (soft dependencies). */
  optional?: string[]
  /** The tables the seed writes, parents first. Removal walks them in reverse. */
  tables: Table[]
  /** Tables of the module that are deliberately not seeded (SQL names), so a coverage check can tell. */
  skip?: string[]
  /** What the app may tune, under `modules.<name>` of its seed config. No organisation values here. */
  settings?: TSettings
  /** Helpers for other modules' plans, under `ctx.services.<name>`. */
  services?: (runtime: { config: Readonly<SeedConfig> }) => Record<string, unknown>
  /** Plans the rows. Pure: everything random comes from `ctx`. */
  plan: (ctx: SeedContext<z.output<TSettings>>, settings: z.output<TSettings>) => void | Promise<void>
  /** Checks the whole plan with the module's own rules (zod schemas, status tables). Return or throw errors. */
  validate?: (plan: SeedPlanView) => SeedValidateResult
  cleanup?: {
    /**
     * How to find this module's rows in a table without a single-column primary key (or with one that holds no
     * marker): `matchSeedRows(teamMembers, (t, seed) => seed.marked(t.teamId))`.
     */
    match?: SeedTableMatch[]
    /** Rows the app made that hang off seed rows (reminders for seed shifts), removed before the module's own rows. */
    also?: SeedTableMatch[]
  }
}

/** Read access to a finished plan, for `validate` hooks and tests. */
export interface SeedPlanView {
  /** Every planned row of `table`. */
  rows: <TTable extends Table>(table: TTable | string) => InferInsertModel<TTable>[]
  /** Planned row counts by SQL table name. */
  counts: () => Record<string, number>
}
