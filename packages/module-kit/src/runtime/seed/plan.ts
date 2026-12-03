import { getTableName } from 'drizzle-orm'
import type { Column, InferInsertModel, Table } from 'drizzle-orm'
import { snakeCase } from 'scule'
import { createSeedFaker, createSeedRandom, seedHash } from './random'
import { resolveSeeds } from './resolve'
import type { SkippedSeed } from './resolve'
import { SEED_ID_BASE, SEED_ID_RANGE, tableShape } from './tables'
import { assertPhoneConfig, assertReservedEmailDomain, emailLocalPart, formatSeedPhone, isReservedEmail } from './guards'
import type {
  SeedConfig,
  SeedContext,
  SeedDefinition,
  SeedOffset,
  SeedPlanView,
  SeedRefs,
  SeedRefsAccessor,
  SeedInsert,
  SeedRow,
  SeedServices,
  SeedSize,
} from './types'

const PREFIX = '[@frigear-nu/module-kit] seed:'
const DAY = 86_400_000

/** One table of a plan: its rows in planning order and the seed that planned each. */
export interface PlannedTable {
  table: Table
  name: string
  rows: SeedRow[]
  owners: string[]
}

/** A login a seed recorded for the report. */
export interface SeedLogin {
  key: string
  email: string
  module: string
}

/** What `createSeedPlan` takes. */
export interface SeedPlanOptions {
  /** The registered seed definitions, in any order. */
  seeds: readonly SeedDefinition[]
  /** The app's seed settings (`server/seed.config.ts`). */
  config?: SeedConfig
  /** The seed number. Default 1. */
  seed?: number
  /** Default: the config's size, else `small`. */
  size?: SeedSize
  /** The time anchor (a `Date` or `YYYY-MM-DD`). Default: today at 00:00 UTC. */
  now?: Date | string
  /** The step whose rows will be written (`ctx.isWriting`); unset: every step. */
  writing?: string
  /** Where skip lines go. */
  log?: (message: string) => void
}

/** A deterministic plan: every row each seed wants, before anything is written. */
export interface SeedPlan extends SeedPlanView {
  seed: number
  size: SeedSize
  now: Date
  config: Readonly<NormalizedSeedConfig>
  /** The seeds in run order. */
  definitions: SeedDefinition[]
  /** Their names: the write steps, in order. */
  order: string[]
  /** Seeds left out for a missing dependency. */
  skipped: SkippedSeed[]
  /** Planned tables by SQL name, in first-planned order. */
  tables: Map<string, PlannedTable>
  logins: SeedLogin[]
  /** The rows `module` planned, by table, in its `tables` order. */
  rowsOf: (module: string) => Array<{ table: Table, name: string, rows: SeedRow[] }>
  /** The definition of a step; throws for an unknown one. */
  definition: (module: string) => SeedDefinition
  /** A stable hash of every planned row: equal inputs give an equal hash. */
  hash: () => string
}

export type NormalizedSeedConfig = SeedConfig & { locales: string[], size: SeedSize, emailDomain: string }

/** Reads and checks the app's seed settings, filling the defaults. */
export function normalizeSeedConfig(config: SeedConfig = {}): NormalizedSeedConfig {
  const locales = config.locales?.length ? [...config.locales] : ['en']
  const emailDomain = (config.emailDomain ?? 'example.test').toLowerCase()
  assertReservedEmailDomain(emailDomain)
  if (config.phone) assertPhoneConfig(config.phone)
  const size = config.size ?? 'small'
  if (size !== 'small' && size !== 'demo') throw new Error(`${PREFIX} size must be "small" or "demo".`)
  return { ...config, locales, size, emailDomain }
}

/** Today (or `date`) at 00:00 UTC. */
export function startOfUtcDay(date: Date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
}

/** Reads a `now` option: a `Date`, an ISO date or date-time, or unset for today at 00:00 UTC. */
export function parseSeedNow(now?: Date | string): Date {
  if (now === undefined || now === '') return startOfUtcDay()
  const date = now instanceof Date ? new Date(now.getTime()) : new Date(now)
  if (Number.isNaN(date.getTime())) throw new Error(`${PREFIX} invalid now ${JSON.stringify(now)}.`)
  return date
}

const OFFSET = /^([+-])(\d+)(mo|min|[ywdhm])$/

/** `from` moved by `offset` (`'+7d'`, `'-10d'`, `'+3h'`, `'+30min'`, `'+2w'`, `'+7mo'`, `'+1y'`, or days). */
export function shiftDate(from: Date, offset: SeedOffset): Date {
  if (typeof offset === 'number') return new Date(from.getTime() + offset * DAY)
  const match = OFFSET.exec(offset.trim())
  if (!match) throw new Error(`${PREFIX} invalid offset ${JSON.stringify(offset)} (use +7d, -10d, +3h, +30min, +2w, +7mo or +1y).`)
  const amount = Number(match[2]) * (match[1] === '-' ? -1 : 1)
  const date = new Date(from.getTime())
  switch (match[3]) {
    case 'y': date.setUTCFullYear(date.getUTCFullYear() + amount)
      break
    case 'mo': date.setUTCMonth(date.getUTCMonth() + amount)
      break
    case 'w': return new Date(from.getTime() + amount * 7 * DAY)
    case 'd': return new Date(from.getTime() + amount * DAY)
    case 'h': return new Date(from.getTime() + amount * 3_600_000)
    default: return new Date(from.getTime() + amount * 60_000)
  }
  return date
}

/** A value as the column stores it: dates become epoch ms in integer columns and ISO strings in text columns. */
function toColumnValue(column: Column, value: unknown): unknown {
  if (!(value instanceof Date)) return value
  if (column.dataType === 'date') return value
  if (column.dataType === 'number') return value.getTime()
  if (column.dataType === 'bigint') return BigInt(value.getTime())
  if (column.dataType === 'string') return value.toISOString()
  return value
}

const matches = <TRow extends SeedRow>(filter?: Partial<TRow> | ((row: TRow) => boolean)) => (row: TRow) => {
  if (!filter) return true
  if (typeof filter === 'function') return filter(row)
  return Object.entries(filter).every(([key, value]) => row[key] === value)
}

/** A JSON value for hashing: keys sorted, dates and bigints as strings. */
const stable = (value: unknown): unknown => {
  if (value instanceof Date) return `date:${value.toISOString()}`
  if (typeof value === 'bigint') return `bigint:${value}`
  if (Array.isArray(value)) return value.map(stable)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable((value as Record<string, unknown>)[key])]))
  }
  return value
}

/**
 * Runs every seed's `plan()` in dependency order and returns the rows. Pure: it reads no database, and the same
 * seeds, config, seed number, size and `now` give the same rows. Does not validate (see `validateSeedPlan`).
 */
export async function createSeedPlan(options: SeedPlanOptions): Promise<SeedPlan> {
  const config = normalizeSeedConfig(options.config)
  const seed = options.seed ?? 1
  if (!Number.isSafeInteger(seed)) throw new Error(`${PREFIX} the seed must be an integer.`)
  const size = options.size ?? config.size
  if (size !== 'small' && size !== 'demo') throw new Error(`${PREFIX} size must be "small" or "demo".`)
  const now = parseSeedNow(options.now)
  const { ordered, skipped } = resolveSeeds(options.seeds, { log: options.log })

  const tables = new Map<string, PlannedTable>()
  const decorators = new Map<string, Array<(row: SeedRow) => SeedRow | undefined>>()
  const emails = new Set<string>()
  const intCounters = new Map<string, number>()
  const logins: SeedLogin[] = []

  const services: Record<string, unknown> = {}
  for (const definition of ordered) {
    if (definition.services) services[definition.name] = definition.services({ config })
  }

  const applyDecoration = (table: Table, row: SeedRow, values: SeedRow | undefined, module: string) => {
    if (!values) return
    const shape = tableShape(table)
    for (const [key, value] of Object.entries(values)) {
      const column = shape.columns[key]
      if (!column) throw new Error(`${PREFIX} [${module}] ${shape.name}.${key}: no such column.`)
      if (value !== undefined) row[key] = toColumnValue(column, value)
    }
  }

  const refsFor = (table: Table, rng: SeedContext['rng']): SeedRefs => {
    const shape = tableShape(table)
    const rows = () => tables.get(shape.name)?.rows ?? []
    const idKey = shape.primaryKey ?? 'id'
    return {
      all: () => [...rows()],
      where: filter => rows().filter(matches(filter)),
      first: filter => rows().find(matches(filter)),
      pick: (filter) => {
        const found = rows().filter(matches(filter))
        if (!found.length) throw new Error(`${PREFIX} no planned ${shape.name} row matches ${typeof filter === 'function' ? 'the filter' : JSON.stringify(filter ?? {})}.`)
        return rng.pick(found)
      },
      byId: (id) => {
        const row = rows().find(candidate => candidate[idKey] === id)
        if (!row) throw new Error(`${PREFIX} no planned ${shape.name} row has ${idKey} ${JSON.stringify(id)}.`)
        return row
      },
      count: () => rows().length,
    }
  }

  for (const definition of ordered) {
    const module = definition.name
    const ownTables = new Set(definition.tables.map(table => getTableName(table)))
    const key = `${seed}:${module}`
    const rng = createSeedRandom(`${key}:rng`)
    const faker = createSeedFaker(`${key}:faker`, config.locales[0]!, now)
    const idCounters = new Map<string, number>()

    let settings: unknown = config.modules?.[module] ?? {}
    if (definition.settings) {
      const parsed = definition.settings.safeParse(settings)
      if (!parsed.success) throw new Error(`${PREFIX} [${module}] invalid settings: ${parsed.error.message}`)
      settings = parsed.data
    }

    const refs = new Proxy(((table: Table) => refsFor(table, rng)) as SeedRefsAccessor, {
      get(target, prop, receiver) {
        if (typeof prop !== 'string' || prop in target) return Reflect.get(target, prop, receiver)
        const entry = tables.get(prop) ?? tables.get(snakeCase(prop))
        if (!entry) throw new Error(`${PREFIX} [${module}] ctx.refs.${prop}: no rows of that table are planned (yet).`)
        return refsFor(entry.table, rng)
      },
    })

    const ctx: SeedContext = {
      module,
      seed,
      size,
      config,
      settings,
      locales: config.locales,
      row: <TTable extends Table>(table: TTable, values: SeedInsert<TTable>) => {
        const shape = tableShape(table)
        if (!ownTables.has(shape.name)) {
          throw new Error(`${PREFIX} [${module}] ${shape.name} is not in the seed's tables; add it there (or use ctx.decorate).`)
        }
        const row: SeedRow = {}
        for (const [field, value] of Object.entries(values as SeedRow)) {
          const column = shape.columns[field]
          if (!column) throw new Error(`${PREFIX} [${module}] ${shape.name}.${field}: no such column.`)
          if (value !== undefined) row[field] = toColumnValue(column, value)
        }
        let entry = tables.get(shape.name)
        if (!entry) tables.set(shape.name, entry = { table, name: shape.name, rows: [], owners: [] })
        entry.rows.push(row)
        entry.owners.push(module)
        for (const decorate of decorators.get(shape.name) ?? []) applyDecoration(table, row, decorate(row), module)
        return row as InferInsertModel<TTable>
      },
      decorate: (table, fn) => {
        const name = getTableName(table)
        const decorate = fn as (row: SeedRow) => SeedRow | undefined
        const list = decorators.get(name) ?? []
        list.push(decorate)
        decorators.set(name, list)
        for (const row of tables.get(name)?.rows ?? []) applyDecoration(table, row, decorate(row), module)
      },
      refs,
      rng,
      faker,
      id: (prefix) => {
        if (!/^[a-z][a-z0-9]*$/i.test(prefix)) throw new Error(`${PREFIX} [${module}] ctx.id(): the prefix must be letters and digits, got ${JSON.stringify(prefix)}.`)
        const count = idCounters.get(prefix) ?? 0
        idCounters.set(prefix, count + 1)
        return `${prefix}_seed_${seedHash(`${seed}:${module}:${prefix}:${count}`).slice(0, 24)}`
      },
      userId: () => nextInt('users'),
      intId: table => nextInt(getTableName(table)),
      now,
      at: (offset, from = now) => shiftDate(from, offset),
      days: (from, to) => {
        const days: Date[] = []
        for (let day = startOfUtcDay(from); day.getTime() <= to.getTime(); day = new Date(day.getTime() + DAY)) days.push(day)
        return days
      },
      epoch: (date, unit = 'ms') => unit === 's' ? Math.floor(date.getTime() / 1000) : date.getTime(),
      t: (text) => {
        const pick = (locale: string) => text[locale] ?? text.en ?? Object.values(text)[0] ?? ''
        if (config.locales.length === 1) return pick(config.locales[0]!)
        return Object.fromEntries(config.locales.map(locale => [locale, pick(locale)]))
      },
      email: (name) => {
        const local = emailLocalPart(name)
        let email = `${local}@${config.emailDomain}`
        for (let suffix = 2; emails.has(email); suffix++) email = `${local}.${suffix}@${config.emailDomain}`
        emails.add(email)
        return email
      },
      phone: () => {
        const phone = config.phone
        if (!phone) throw new Error(`${PREFIX} [${module}] ctx.phone() needs \`phone\` in the app's seed config.`)
        const digits = phone.digits ?? 8
        let national = phone.undialable
        while (national.length < digits) national += String(rng.int(0, 9))
        const value = formatSeedPhone(phone.prefix, national)
        if (phone.pattern && !phone.pattern.test(value)) throw new Error(`${PREFIX} [${module}] ${value} does not match the phone pattern.`)
        return value
      },
      count: counts => counts[size],
      login: (loginKey, email) => {
        if (!isReservedEmail(email)) throw new Error(`${PREFIX} [${module}] login ${email} is not on a reserved domain.`)
        logins.push({ key: loginKey, email, module })
      },
      services: services as unknown as SeedServices,
      isWriting: name => options.writing === undefined || options.writing === name,
    }

    await definition.plan(ctx as never, settings as never)
  }

  function nextInt(counter: string): number {
    const count = intCounters.get(counter) ?? 0
    if (count >= SEED_ID_RANGE) throw new Error(`${PREFIX} the reserved id range of ${counter} is used up.`)
    intCounters.set(counter, count + 1)
    return SEED_ID_BASE + count
  }

  const byName = new Map(ordered.map(definition => [definition.name, definition]))
  const resolveTable = (table: Table | string) => tables.get(typeof table === 'string' ? table : getTableName(table))

  return {
    seed,
    size,
    now,
    config,
    definitions: ordered,
    order: ordered.map(definition => definition.name),
    skipped,
    tables,
    logins,
    rows: <TTable extends Table>(table: TTable | string) => [...resolveTable(table)?.rows ?? []] as InferInsertModel<TTable>[],
    counts: () => Object.fromEntries([...tables.values()].map(entry => [entry.name, entry.rows.length])),
    rowsOf: (module) => {
      const definition = byName.get(module)
      if (!definition) return []
      return definition.tables.flatMap((table) => {
        const entry = tables.get(getTableName(table))
        if (!entry) return []
        const rows = entry.rows.filter((_, index) => entry.owners[index] === module)
        return rows.length ? [{ table: entry.table, name: entry.name, rows }] : []
      })
    },
    definition: (module) => {
      const definition = byName.get(module)
      if (!definition) throw new Error(`${PREFIX} no seed step "${module}".`)
      return definition
    },
    hash: () => {
      const names = [...tables.keys()].sort()
      return seedHash(JSON.stringify(names.map(name => [name, stable(tables.get(name)!.rows)])))
    },
  }
}
