import { schema } from '@nuxthub/db'
import { inArray } from 'drizzle-orm'

// Stands in for a host that keeps an external id on `users` (`server/db/extend.sqlite.ts`): the wristband import may
// match a `peopleNumber` column by it, inside the import's own users query (no query here). The hook and each use of
// its condition are logged, so the tests see one call and one users query per import.
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('operations:wristbands:identities', ({ operationId, identities }) => {
    testHookLog.push({ name: 'wristbands:identities', id: operationId })
    identities.push({
      column: 'peopleNumber',
      aliases: ['peoplenumber', 'personnumber'],
      normalize: value => value.trim() || null,
      where: (values) => {
        testHookLog.push({ name: 'wristbands:identities:where', id: operationId })
        return inArray(schema.users.peopleNumber, values)
      },
      key: user => user.peopleNumber as string | null | undefined,
    })
  })
})
