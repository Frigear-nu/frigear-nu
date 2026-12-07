import { text } from 'drizzle-orm/pg-core'
import { defineTableColumns } from '@frigear-nu/module-kit/utils'

// A host-like column on `users` (as a host's `server/db/extend.postgresql.ts` adds it): an id in an external system that
// `server/plugins/wristband-identities.ts` lets the wristband import find people by.
export const users = defineTableColumns({
  peopleNumber: text(),
})
