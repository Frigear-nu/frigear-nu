import { db, schema } from '@nuxthub/db'
import { desc, eq } from 'drizzle-orm'
import type { userTermsAcceptances as TermsTable } from '../../db/terms.sqlite'
import { toUsersTermsClaim } from '../../utils/terms-claim'

// Publishes the user's latest terms acceptance as the `terms` claim (profile scope) to applications that sign in here;
// one that tracks the same terms records it instead of asking again. Registered with `users.terms` and
// `@frigear-nu/oauth-server`; the OAuth server itself knows nothing about terms.

/** What this plugin reads and writes of oauth-server's `oauth:claims` context (its `ClaimsContext`). */
export interface UsersTermsClaimsContext {
  user: { id: number }
  scope: string[]
  tokenType: string
  claims: Record<string, unknown>
}

/** Adds the `terms` claim: identity claims only (access tokens stay bare), with the profile scope, never replacing one. */
export async function addUserTermsClaim(ctx: UsersTermsClaimsContext) {
  if (ctx.tokenType === 'access_token' || !ctx.scope.includes('profile') || 'terms' in ctx.claims) return
  const table = (schema as unknown as { userTermsAcceptances: typeof TermsTable }).userTermsAcceptances
  const [row] = await db.select().from(table).where(eq(table.userId, Number(ctx.user.id)))
    .orderBy(desc(table.acceptedAt), desc(table.id)).limit(1)
  if (row) ctx.claims.terms = toUsersTermsClaim(row)
}

export default defineNitroPlugin((nitro) => {
  const hooks = nitro.hooks as unknown as { hook: (name: 'oauth:claims', handler: (ctx: UsersTermsClaimsContext) => Promise<void>) => void }
  hooks.hook('oauth:claims', async (ctx) => {
    try {
      await addUserTermsClaim(ctx)
    }
    catch (error) {
      // A missing claim only means the application asks the user itself.
      console.error(`[users] Could not add the terms claim for user ${ctx.user.id}.`, error)
    }
  })
})
