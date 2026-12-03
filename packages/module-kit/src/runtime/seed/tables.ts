import { getTableColumns, getTableName, is, sql } from 'drizzle-orm'
import type { Column, SQL, Table } from 'drizzle-orm'
import { SQLiteTable, getTableConfig as getSqliteTableConfig } from 'drizzle-orm/sqlite-core'
import { PgTable, getTableConfig as getPgTableConfig } from 'drizzle-orm/pg-core'
import type { SeedMarks } from './types'

/** The first integer id the seed allocates (users and every other integer primary key). */
export const SEED_ID_BASE = 900_000_000
/** The reserved integer range is `[SEED_ID_BASE, SEED_ID_BASE + SEED_ID_RANGE)`. */
export const SEED_ID_RANGE = 100_000_000
/** An existing id this close below the range makes the seed refuse, so real ids can never grow into it. */
export const SEED_ID_MARGIN = 1_000_000
/** The marker inside every seed text id: `<prefix>_seed_<hex>`. Real ids are `<prefix>_<32 hex>` and never hold it. */
export const SEED_ID_MARKER = '_seed_'
/** Cloudflare D1 binds at most 100 parameters per statement. */
export const SEED_MAX_PARAMS = 100

/** Whether a text value carries the seed marker. */
export const isSeedTextId = (value: unknown): value is string => typeof value === 'string' && value.includes(SEED_ID_MARKER)
/** Whether a number is in the reserved range. */
export const isSeedIntId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= SEED_ID_BASE && value < SEED_ID_BASE + SEED_ID_RANGE

export interface TableShape {
  name: string
  /** Columns by drizzle property name. */
  columns: Record<string, Column>
  /** The property name of the single-column primary key, if any. */
  primaryKey?: string
  /** The kind of that key. */
  primaryKind?: 'text' | 'integer'
  /** Property-name tuples that must be unique (primary keys, unique columns, unique indexes and constraints). */
  uniques: string[][]
  dialect: 'sqlite' | 'postgresql' | 'unknown'
}

const shapes = new WeakMap<Table, TableShape>()

const isIntegerColumn = (column: Column) =>
  column.dataType === 'number' && /int|serial/i.test(column.columnType)

/** Reads what the seed needs to know about a drizzle table, once per table. */
export function tableShape(table: Table): TableShape {
  const cached = shapes.get(table)
  if (cached) return cached

  const columns = getTableColumns(table) as Record<string, Column>
  const keyOf = new Map<Column, string>()
  const keyByName = new Map<string, string>()
  for (const [key, column] of Object.entries(columns)) {
    keyOf.set(column, key)
    keyByName.set(column.name, key)
  }
  const resolveKey = (column: unknown): string | undefined => {
    if (!column || typeof column !== 'object') return undefined
    return keyOf.get(column as Column) ?? keyByName.get((column as Column).name)
  }

  const dialect = is(table, SQLiteTable) ? 'sqlite' : is(table, PgTable) ? 'postgresql' : 'unknown'
  const config = dialect === 'sqlite'
    ? getSqliteTableConfig(table as SQLiteTable)
    : dialect === 'postgresql' ? getPgTableConfig(table as PgTable) : undefined

  const uniques: string[][] = []
  const primaryColumns = Object.entries(columns).filter(([, column]) => column.primary).map(([key]) => key)
  if (primaryColumns.length) uniques.push(primaryColumns)
  for (const [key, column] of Object.entries(columns)) {
    if (column.isUnique && !column.primary) uniques.push([key])
  }
  const compositeKeys = (config?.primaryKeys ?? []) as Array<{ columns: Column[] }>
  for (const key of compositeKeys) {
    const keys = key.columns.map(resolveKey)
    if (keys.every(Boolean)) uniques.push(keys as string[])
  }
  const constraints = (config?.uniqueConstraints ?? []) as Array<{ columns: Column[] }>
  for (const constraint of constraints) {
    const keys = constraint.columns.map(resolveKey)
    if (keys.every(Boolean)) uniques.push(keys as string[])
  }
  const indexes = (config?.indexes ?? []) as Array<{ config: { unique?: boolean, columns: unknown[], where?: unknown } }>
  for (const index of indexes) {
    // A partial unique index (`where`) only holds for some rows; leave it to the database.
    if (!index.config.unique || index.config.where) continue
    const keys = index.config.columns.map(resolveKey)
    if (keys.length && keys.every(Boolean)) uniques.push(keys as string[])
  }

  let primaryKey: string | undefined
  let primaryKind: TableShape['primaryKind']
  if (primaryColumns.length === 1 && !compositeKeys.length) {
    primaryKey = primaryColumns[0]
    const column = columns[primaryKey!]!
    primaryKind = isIntegerColumn(column) ? 'integer' : column.dataType === 'string' ? 'text' : undefined
    if (!primaryKind) primaryKey = undefined
  }

  const shape: TableShape = {
    name: getTableName(table),
    columns,
    primaryKey,
    primaryKind,
    uniques: dedupe(uniques),
    dialect,
  }
  shapes.set(table, shape)
  return shape
}

const dedupe = (lists: string[][]) => {
  const seen = new Set<string>()
  return lists.filter((list) => {
    const key = [...list].sort().join('\u0000')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** Whether the database fills a column the seed leaves out: a default, a generated value or an auto-increment key. */
export function columnHasDefault(column: Column): boolean {
  if (column.hasDefault || column.default !== undefined || column.defaultFn || column.onUpdateFn) return true
  if (column.generated || column.generatedIdentity) return true
  // sqlite's `integer primary key` is the rowid: filled on insert.
  return column.primary && column.columnType === 'SQLiteInteger'
}

/** The `_seed_` text marker or the reserved integer range on a column. Binds one parameter at most. */
export function markedCondition(column: unknown): SQL {
  const target = column as Column
  if (isIntegerColumn(target)) {
    return sql`(${target} >= ${sql.raw(String(SEED_ID_BASE))} and ${target} < ${sql.raw(String(SEED_ID_BASE + SEED_ID_RANGE))})`
  }
  return sql`${target} like ${'%\\_seed\\_%'} escape '\\'`
}

export const seedMarks: SeedMarks = { marked: markedCondition }

/** How many rows of `table` fit in one insert under D1's bound-parameter limit (every column binds one value). */
export function insertChunkSize(table: Table, maxParams = SEED_MAX_PARAMS): number {
  const count = Object.keys(tableShape(table).columns).length
  if (count > maxParams) {
    throw new Error(`[@frigear-nu/module-kit] seed: table "${getTableName(table)}" has ${count} columns, more than the ${maxParams} parameters one insert may bind.`)
  }
  return Math.max(1, Math.floor(maxParams / count))
}
