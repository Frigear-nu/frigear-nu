import { boolean } from 'drizzle-orm/pg-core'
import { defineTableColumns } from '@frigear-nu/module-kit/utils'

// A host-like column on `users` (as a host's `server/db/extend.postgresql.ts` adds it), for the `crew:members` listener
// in `server/plugins/crew-badges.ts`.
export const users = defineTableColumns({
  flagged: boolean().notNull().default(false),
})
