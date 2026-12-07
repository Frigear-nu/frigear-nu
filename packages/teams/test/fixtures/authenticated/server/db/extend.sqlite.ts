import { integer } from 'drizzle-orm/sqlite-core'
import { defineTableColumns } from '@frigear-nu/module-kit/utils'

// A host-like column on `users` (as a host's `server/db/extend.sqlite.ts` adds it), for the `users:dto` and
// `teams:public:members` listeners in `server/plugins/hidden-avatars.ts`.
export const users = defineTableColumns({
  hideAvatar: integer({ mode: 'boolean' }).notNull().default(false),
})
