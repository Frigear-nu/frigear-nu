import { db, schema } from '@nuxthub/db'
import { asc, eq } from 'drizzle-orm'
import type { Column, SQL, Table } from 'drizzle-orm'
import { searchContains } from '@frigear-nu/module-kit/server'
import type { Translated } from '../../../types'

// Both tables keep `searchText`: the name in every language (and the operation's slug), folded for search.
type NamedTable = Table & { id: Column, name: Column, searchText: Column }
type NameRow = { id: unknown, name: unknown }
type NameQuery = {
  where: (condition: SQL | undefined) => NameQuery
  orderBy: (...columns: SQL[]) => NameQuery
  limit: (count: number) => Promise<NameRow[]>
}
type NameLookup = {
  select: (fields: Record<string, Column>) => { from: (table: Table) => NameQuery }
}

// The owner types teams answers for: `team` always, `operation` when `@frigear-nu/operations` is installed (its table
// is then in the schema). Teams does not import operations.
const ownerTables = (): Record<string, NamedTable | undefined> => ({
  team: schema.teams as unknown as NamedTable,
  operation: (schema as Record<string, unknown>).operations as NamedTable | undefined,
})
const ownerTable = (type: string) => {
  const tables = ownerTables()
  return Object.hasOwn(tables, type) ? tables[type] : undefined
}

// Teams' own answers to `teams:owner:resolve` and `teams:owner:search`, always on:
// - `team`: the team's name, and whether it exists; teams by name.
// - `operation`: the same, read from the `operations` table when it is there.
// Other owner types are left to the app's listeners.
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('teams:owner:resolve', async (ctx) => {
    const table = ownerTable(ctx.owner.type)
    if (!table) return
    if (!ctx.owner.id) {
      ctx.exists = false
      return
    }
    const [row] = await (db as unknown as NameLookup).select({ id: table.id, name: table.name }).from(table)
      .where(eq(table.id, ctx.owner.id)).limit(1)
    ctx.exists = !!row
    if (row) ctx.label = row.name as Translated
  })

  nitro.hooks.hook('teams:owner:search', async (ctx) => {
    const table = ownerTable(ctx.type)
    if (!table) return
    ctx.searchable = true
    if (ctx.limit <= 0) return
    // The folded search column matches `Ø`, `Æ` and `Å` in any case on sqlite too; it starts with the name, so it
    // orders by name as well (the name itself is JSON).
    const rows = await (db as unknown as NameLookup).select({ id: table.id, name: table.name }).from(table)
      .where(ctx.q.trim() ? searchContains(table.searchText, ctx.q) : undefined)
      .orderBy(asc(table.searchText), asc(table.id))
      .limit(ctx.limit)
    ctx.results.push(...rows.map(row => ({ id: String(row.id), label: row.name as Translated })))
  })
})
