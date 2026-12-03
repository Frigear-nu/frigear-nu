import { getTableName, lt, sql } from 'drizzle-orm'
import type { Column, SQL, Table } from 'drizzle-orm'
import type { SeedPlan } from './plan'
import { SEED_ID_BASE, SEED_ID_MARGIN, insertChunkSize, markedCondition, seedMarks, tableShape } from './tables'
import { seedMatchFor } from './validate'
import type { SeedDefinition, SeedRow } from './types'

const PREFIX = '[@frigear-nu/module-kit] seed:'

type Rows = Array<Record<string, unknown>>

/** Why a write was refused: seed rows of another run are there, or the app's own ids come close to the reserved range. */
export type SeedRefusalCode = 'seed_foreign_rows' | 'seed_id_range'

/** A write the database's current content refuses (nothing of the table was written). `code` names the reason. */
export class SeedRefusedError extends Error {
  constructor(public readonly code: SeedRefusalCode, message: string) {
    super(message)
    this.name = 'SeedRefusedError'
  }
}

/**
 * The part of a drizzle database the seed uses: `db` of `@nuxthub/db` on either dialect. Plain inserts, selects and
 * deletes only (no transactions, `batch`, `run` or `PRAGMA`), each binding at most 100 parameters, so it runs on D1.
 */
export interface SeedDatabase {
  select: (fields: Record<string, unknown>) => { from: (table: Table) => { where: (where: SQL | undefined) => PromiseLike<Rows> } }
  insert: (table: Table) => { values: (rows: Rows) => PromiseLike<unknown> }
  delete: (table: Table) => { where: (where: SQL) => PromiseLike<unknown> }
}

/** What one table of a step did. */
export interface SeedTableResult {
  table: string
  /** Rows the step planned for the table. */
  planned: number
  /** Rows inserted now. */
  inserted: number
  /** Planned rows that were there already (a resumed step). */
  existing: number
}

/** What one write step did. */
export interface SeedStepResult {
  step: string
  tables: SeedTableResult[]
}

/** Rows removed from one table. */
export interface SeedRemoveResult {
  table: string
  deleted: number
}

const count = async (db: SeedDatabase, table: Table, where: SQL): Promise<number> => {
  const rows = await db.select({ count: sql<number>`count(*)` }).from(table).where(where)
  return Number(rows[0]?.count ?? 0)
}

/** How a table's seed rows are found: the marked primary key, or the owner's `cleanup.match`. */
function rowFinder(definition: SeedDefinition, table: Table): { where: SQL, key?: string } {
  const match = seedMatchFor(definition, table)
  if (match) return { where: match.where(table, seedMarks) }
  const shape = tableShape(table)
  if (!shape.primaryKey) throw new Error(`${PREFIX} ${shape.name} has no single-column id and [${definition.name}] no cleanup.match for it.`)
  return { where: markedCondition(shape.columns[shape.primaryKey]), key: shape.primaryKey }
}

/** The marked primary keys of `table` already in the database. */
async function existingKeys(db: SeedDatabase, table: Table, key: string, where: SQL): Promise<Set<unknown>> {
  const column = tableShape(table).columns[key] as Column
  const rows = await db.select({ id: column }).from(table).where(where)
  return new Set(rows.map(row => row.id))
}

async function insertRows(db: SeedDatabase, table: Table, rows: SeedRow[]): Promise<void> {
  const size = insertChunkSize(table)
  for (let index = 0; index < rows.length; index += size) {
    await db.insert(table).values(rows.slice(index, index + size))
  }
}

/**
 * Writes the rows of one step (one seed) of `plan`. Every step re-plans the same rows, so the steps can run in
 * separate requests: rows already in the database are skipped, which also resumes a step that failed halfway.
 *
 * Refuses when the table holds seed rows the plan does not have (demo data from another seed number: remove
 * it first), or, for an integer id, when an id the app made is within 1 000 000 of the reserved range.
 */
export async function writeSeedStep(db: SeedDatabase, plan: SeedPlan, step: string): Promise<SeedStepResult> {
  const definition = plan.definition(step)
  const result: SeedStepResult = { step, tables: [] }

  for (const { table, name, rows } of plan.rowsOf(step)) {
    const finder = rowFinder(definition, table)
    const shape = tableShape(table)

    if (finder.key) {
      const key = finder.key
      const existing = await existingKeys(db, table, key, finder.where)
      const plannedKeys = new Set(plan.tables.get(name)!.rows.map(row => row[key]))
      const foreign = [...existing].filter(id => !plannedKeys.has(id))
      if (foreign.length) {
        throw new SeedRefusedError('seed_foreign_rows', `${PREFIX} ${name} holds ${foreign.length} seed row(s) this plan does not have (demo data from another seed number); remove it first.`)
      }
      if (shape.primaryKind === 'integer') {
        const column = shape.columns[key] as Column
        const [top] = await db.select({ max: sql<number | null>`max(${column})` }).from(table).where(lt(column, SEED_ID_BASE))
        const max = top?.max === null || top?.max === undefined ? undefined : Number(top.max)
        if (max !== undefined && max >= SEED_ID_BASE - SEED_ID_MARGIN) {
          throw new SeedRefusedError('seed_id_range', `${PREFIX} ${name}.${key} is already at ${max}, within ${SEED_ID_MARGIN} of the reserved seed range (${SEED_ID_BASE}); refusing to write.`)
        }
      }
      const missing = rows.filter(row => !existing.has(row[key]))
      await insertRows(db, table, missing)
      result.tables.push({ table: name, planned: rows.length, inserted: missing.length, existing: rows.length - missing.length })
      continue
    }

    // Matched by a condition, not by id: all there → skip; some there → a failed run, so write them again.
    const present = await count(db, table, finder.where)
    if (present === rows.length) {
      result.tables.push({ table: name, planned: rows.length, inserted: 0, existing: present })
      continue
    }
    if (present) await db.delete(table).where(finder.where)
    await insertRows(db, table, rows)
    result.tables.push({ table: name, planned: rows.length, inserted: rows.length, existing: 0 })
  }
  return result
}

/** Writes every step of `plan`, in order. */
export async function writeSeed(db: SeedDatabase, plan: SeedPlan): Promise<SeedStepResult[]> {
  const results: SeedStepResult[] = []
  for (const step of plan.order) results.push(await writeSeedStep(db, plan, step))
  return results
}

/** Whether a step's rows are in the database. */
export type SeedStepState = 'done' | 'partial' | 'pending'

export interface SeedStepStatus {
  step: string
  state: SeedStepState
  tables: Array<{ table: string, planned: number, present: number }>
}

/** Which steps of `plan` are written, by looking for their marked rows (one select per table). */
export async function seedStepStatus(db: SeedDatabase, plan: SeedPlan): Promise<SeedStepStatus[]> {
  const keyCache = new Map<string, Set<unknown>>()
  const statuses: SeedStepStatus[] = []
  for (const step of plan.order) {
    const definition = plan.definition(step)
    const tables: SeedStepStatus['tables'] = []
    for (const { table, name, rows } of plan.rowsOf(step)) {
      const finder = rowFinder(definition, table)
      if (finder.key) {
        const cacheKey = `${name}:${finder.key}`
        let existing = keyCache.get(cacheKey)
        if (!existing) keyCache.set(cacheKey, existing = await existingKeys(db, table, finder.key, finder.where))
        tables.push({ table: name, planned: rows.length, present: rows.filter(row => existing!.has(row[finder.key!])).length })
      }
      else {
        tables.push({ table: name, planned: rows.length, present: Math.min(rows.length, await count(db, table, finder.where)) })
      }
    }
    const planned = tables.reduce((sum, table) => sum + table.planned, 0)
    const present = tables.reduce((sum, table) => sum + table.present, 0)
    const state: SeedStepState = present === planned ? 'done' : present === 0 ? 'pending' : 'partial'
    statuses.push({ step, state, tables })
  }
  return statuses
}

/**
 * Removes the seed rows of `definitions` (in run order) from the database, last seed first: each seed's
 * `cleanup.also` rows, then its tables in reverse, by their marked ids (`LIKE '%\_seed\_%'`, or the reserved integer
 * range) or `cleanup.match`. Pass `step` to remove one seed only. Never empties a table.
 */
export async function removeSeedRows(db: SeedDatabase, definitions: readonly SeedDefinition[], options: { step?: string } = {}): Promise<SeedRemoveResult[]> {
  const selected = options.step ? definitions.filter(definition => definition.name === options.step) : [...definitions]
  if (options.step && !selected.length) throw new Error(`${PREFIX} no seed step "${options.step}".`)
  const results: SeedRemoveResult[] = []
  const remove = async (table: Table, where: SQL) => {
    const deleted = await count(db, table, where)
    if (deleted) await db.delete(table).where(where)
    results.push({ table: getTableName(table), deleted })
  }
  for (const definition of selected.reverse()) {
    for (const also of definition.cleanup?.also ?? []) await remove(also.table, also.where(also.table, seedMarks))
    for (const table of [...definition.tables].reverse()) await remove(table, rowFinder(definition, table).where)
  }
  return results
}
