import { schema } from '@nuxthub/db'
import { defineSearchIndex } from '@frigear-nu/module-kit/server'
import { userSearchTextOf } from './utils/user-search'

// `users.searchText` for the `search:reindex` task, computed like every name and nickname write (`withUserSearchText`).
export default defineSearchIndex({
  table: schema.users,
  columns: user => ({ searchText: userSearchTextOf({ name: user.name ?? '', nickname: user.nickname ?? null }) }),
})
