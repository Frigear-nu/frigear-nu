import { like } from 'drizzle-orm'
import { schema } from '@nuxthub/db'

// Test listener: mirrors `server/policies.ts` on the staff lists, which check `forms:manage` without a record and so
// run no record policy. Staff on `@scoped.test` see only the `scoped-*` forms.
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('forms:list:filter', ({ principal, where }) => {
    if (String(principal.user.email).endsWith('@scoped.test')) where.push(like(schema.forms.slug, 'scoped-%'))
  })
})
