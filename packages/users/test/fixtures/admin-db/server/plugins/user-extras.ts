import { schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'

// Stands in for a host that keeps its own columns on `users` (`server/db/extend.sqlite.ts`): it copies them into the user
// DTOs, adds a badge to the admin list and lets the list search and filter by them, all from the rows and the query the
// module already has (no query here).
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('users:dto', ({ kind, rows, dtos }) => {
    rows.forEach((row, index) => {
      Object.assign(dtos[index]!, { externalId: row.externalId ?? null })
      if (kind === 'admin' && row.flagged) {
        Object.assign(dtos[index]!, { badges: [{ key: 'flagged', labelKey: 'test.badges.flagged', label: 'Flagged', icon: 'i-lucide-flag', color: 'warning' }] })
      }
    })
  })
  nitro.hooks.hook('users:admin:list', ({ query, search, filters }) => {
    if (typeof query.q === 'string' && query.q) search.push(eq(schema.users.externalId, query.q.trim()))
    if (query.flagged === 'true') filters.push(eq(schema.users.flagged, true))
  })
})

declare module '@frigear-nu/users' {
  interface UserDtoExtensions {
    externalId?: string | null
    flagged?: boolean
  }
}
