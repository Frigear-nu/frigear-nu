import { describe, it } from 'vitest'
import { expectSchemaParity } from '@frigear-nu/module-kit/testing'
import * as schemaSqlite from '../src/runtime/server/db/schema.sqlite'
import * as schemaPostgresql from '../src/runtime/server/db/schema.postgresql'
import * as customersSqlite from '../src/runtime/server/db/customers.sqlite'
import * as customersPostgresql from '../src/runtime/server/db/customers.postgresql'

// The postgresql schema must stay in sync with the sqlite one: same tables, columns, defaults, indexes and keys.
describe('schema dialects', () => {
  it('schema.postgresql matches schema.sqlite', () => {
    expectSchemaParity(schemaSqlite, schemaPostgresql)
  })

  it('customers.postgresql matches customers.sqlite', () => {
    expectSchemaParity(customersSqlite, customersPostgresql)
  })
})
