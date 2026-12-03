import { getTableName } from 'drizzle-orm'
import type { Table } from 'drizzle-orm'
import type { SeedPlan } from './plan'
import { columnHasDefault, isSeedIntId, isSeedTextId, tableShape } from './tables'
import { isReservedEmail, isSeedPhone } from './guards'
import type { SeedDefinition, SeedTableMatch } from './types'

/** A plan that breaks a rule; `errors` lists every problem found. */
export class SeedValidationError extends Error {
  constructor(public readonly errors: string[]) {
    const shown = errors.slice(0, 20)
    const more = errors.length > shown.length ? `\n  … and ${errors.length - shown.length} more` : ''
    super(`[@frigear-nu/module-kit] seed: the plan is invalid:\n  ${shown.join('\n  ')}${more}`)
    this.name = 'SeedValidationError'
  }
}

const EMAIL = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/
const PHONE_KEY = /phone/i

/** The `cleanup.match` entry of `definition` for `table`, if any. */
export function seedMatchFor(definition: SeedDefinition, table: Table): SeedTableMatch | undefined {
  const name = getTableName(table)
  return definition.cleanup?.match?.find(entry => getTableName(entry.table) === name)
}

const describe = (value: unknown) => JSON.stringify(value, (_, v) => typeof v === 'bigint' ? String(v) : v)

/** Strings anywhere inside a value (JSON columns included). */
function* strings(value: unknown): Generator<string> {
  if (typeof value === 'string') yield value
  else if (Array.isArray(value)) for (const item of value) yield* strings(item)
  else if (value && typeof value === 'object' && !(value instanceof Date)) for (const item of Object.values(value)) yield* strings(item)
}

/**
 * Checks a plan before anything is written: every `notNull` column without a default has a value, uniques hold inside
 * the plan, every row has a marked id (or its seed's `cleanup.match`), every email is on a reserved domain, every
 * phone is undialable, and every seed's own `validate` hook passes. Throws a {@link SeedValidationError}.
 */
export async function validateSeedPlan(plan: SeedPlan): Promise<void> {
  const errors = new Set<string>()
  const owners = new Map(plan.definitions.map(definition => [definition.name, definition]))

  for (const entry of plan.tables.values()) {
    const shape = tableShape(entry.table)
    const required = Object.entries(shape.columns).filter(([, column]) => column.notNull && !columnHasDefault(column))

    entry.rows.forEach((row, index) => {
      const owner = owners.get(entry.owners[index]!)!
      for (const [key, column] of required) {
        if (row[key] === undefined || row[key] === null) errors.add(`${shape.name}.${column.name}: not null and no seed provides it`)
      }

      if (shape.primaryKey && !seedMatchFor(owner, entry.table)) {
        const id = row[shape.primaryKey]
        if (shape.primaryKind === 'text' && !isSeedTextId(id)) {
          errors.add(`${shape.name}.${shape.primaryKey}: [${owner.name}] seed rows need a marked id from ctx.id(prefix), got ${describe(id)}`)
        }
        if (shape.primaryKind === 'integer' && !isSeedIntId(id)) {
          errors.add(`${shape.name}.${shape.primaryKey}: [${owner.name}] seed rows need an id from the reserved range (ctx.userId() / ctx.intId(table)), got ${describe(id)}`)
        }
      }
      else if (!shape.primaryKey && !seedMatchFor(owner, entry.table)) {
        errors.add(`${shape.name}: [${owner.name}] has no single-column id, so seed rows cannot be found again; add a cleanup.match for it`)
      }

      for (const [key, value] of Object.entries(row)) {
        for (const text of strings(value)) {
          if (text.includes('@') && EMAIL.test(text) && !isReservedEmail(text)) {
            errors.add(`${shape.name}.${key}: ${text} is not on a reserved domain`)
          }
        }
        if (PHONE_KEY.test(key) && typeof value === 'string' && value) {
          if (!plan.config.phone) errors.add(`${shape.name}.${key}: a phone number without \`phone\` in the seed config`)
          else if (!isSeedPhone(value, plan.config.phone)) errors.add(`${shape.name}.${key}: ${value} is not an undialable seed number`)
        }
      }
    })

    for (const columns of shape.uniques) {
      const seen = new Set<string>()
      for (const row of entry.rows) {
        const values = columns.map(key => row[key])
        if (values.some(value => value === undefined || value === null)) continue
        const key = describe(values)
        if (seen.has(key)) errors.add(`${shape.name}: duplicate (${columns.join(', ')}) = ${key}`)
        seen.add(key)
      }
    }
  }

  for (const definition of plan.definitions) {
    if (!definition.validate) continue
    try {
      const result = await definition.validate(plan)
      for (const message of result ?? []) errors.add(`[${definition.name}] ${message}`)
    }
    catch (error) {
      errors.add(`[${definition.name}] ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  if (errors.size) throw new SeedValidationError([...errors])
}
