import { describe, it } from 'vitest'
import { expectSchemaParity } from '@frigear-nu/module-kit/testing'
import * as linksSqlite from '../src/runtime/server/db/links.sqlite'
import * as linksPostgresql from '../src/runtime/server/db/links.postgresql'

describe('schema dialects', () => {
  it('links.postgresql matches links.sqlite', () => {
    expectSchemaParity(linksSqlite, linksPostgresql)
  })
})
