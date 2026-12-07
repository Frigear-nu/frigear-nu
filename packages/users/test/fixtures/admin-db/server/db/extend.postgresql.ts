import { boolean, text } from 'drizzle-orm/pg-core'
import { defineTableColumns } from '@frigear-nu/module-kit/utils'

// Host-like columns on `users` (as a host's `server/db/extend.postgresql.ts` adds them), for the `users:dto` and
// `users:admin:list` hooks in `server/plugins/user-extras.ts`.
export const users = defineTableColumns({
  externalId: text(),
  flagged: boolean().notNull().default(false),
})
