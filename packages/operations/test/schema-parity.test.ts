import { describe, it } from 'vitest'
import { expectSchemaParity } from '@frigear-nu/module-kit/testing'
import * as schemaSqlite from '../src/runtime/server/db/schema.sqlite'
import * as schemaPostgresql from '../src/runtime/server/db/schema.postgresql'
import * as wristbandsSqlite from '../src/runtime/server/db/wristbands.sqlite'
import * as wristbandsPostgresql from '../src/runtime/server/db/wristbands.postgresql'

// The postgresql schema must stay in sync with the sqlite one: same tables, columns, defaults, indexes and keys.
describe('schema dialects', () => {
  it('schema.postgresql matches schema.sqlite', () => {
    expectSchemaParity(schemaSqlite, schemaPostgresql)
  })

  it('wristbands.postgresql matches wristbands.sqlite', () => {
    expectSchemaParity(wristbandsSqlite, wristbandsPostgresql)
  })
})
