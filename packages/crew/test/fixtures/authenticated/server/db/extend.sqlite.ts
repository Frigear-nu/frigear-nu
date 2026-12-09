import { integer } from 'drizzle-orm/sqlite-core'
import { defineTableColumns } from '@frigear-nu/module-kit/utils'

// A host-like column on `users` (as a host's `server/db/extend.sqlite.ts` adds it), for the `crew:members` listener in
// `server/plugins/crew-badges.ts`.
export const users = defineTableColumns({
  flagged: integer({ mode: 'boolean' }).notNull().default(false),
})
