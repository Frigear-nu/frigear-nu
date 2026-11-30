import type { UserDeletedContext } from '../../../types'
import { matchUsersTermsClaim } from '../../utils/terms-claim'

/** What the frigear.nu login hands this plugin (auth's `auth:frigear:login` context, `FrigearLoginContext`). */
export interface UsersTermsLoginContext {
  user: { id: number } & Record<string, unknown>
  claims: Record<string, unknown>
}

/**
 * At a frigear.nu login: the `terms` claim (profile scope) is recorded as an acceptance
 * here (`source: 'oauth'`, at the time it was given there) when it is for the same terms, the current version and the
 * same text, and the user has not accepted this version here yet. Anything else is left to the prompt.
 */
export async function storeFrigearTermsClaim(ctx: UsersTermsLoginContext) {
  const config = usersTermsConfig()
  if (!config) return
  const match = matchUsersTermsClaim(ctx.claims.terms, config)
  if (!match) return
  const userId = Number(ctx.user.id)
  const status = await usersTermsStatus(undefined, userId)
  if (status.upToDate) return
  // No request details: the acceptance was given at the other site, which keeps its own proof (IP hash, User-Agent).
  await usersRecordTermsAcceptance(undefined, userId, { locale: match.locale, source: 'oauth', acceptedAt: match.acceptedAt })
}

// With `users.terms`: a new account accepts the terms on the registration form (`extras.users.termsVersion`, sent by
// the `auth.register` widget), and a deleted user's history goes with them (`users:deleted`, the table has no foreign
// key). A failed sign-up record is only logged: the prompt a signed-in user gets for terms they have not accepted asks
// them again, so nobody goes on without a record.
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('auth:user:created', async (ctx) => {
    const extra = ctx.extras?.users
    if (!extra || typeof extra !== 'object') return
    const { termsVersion, locale } = extra as { termsVersion?: unknown, locale?: unknown }
    const config = usersTermsConfig(ctx.event)
    // An older version (the form was open while the terms changed) is not recorded: the prompt asks for the current one.
    if (!config || typeof termsVersion !== 'string' || termsVersion !== config.version) return
    try {
      await usersRecordTermsAcceptance(ctx.event, Number(ctx.user.id), {
        locale: typeof locale === 'string' ? locale.slice(0, 35) : null,
        source: 'sign-up',
      })
    }
    catch (error) {
      console.error(`[users] Could not record the terms acceptance of the new account ${ctx.user.id}.`, error)
    }
  })
  const hooks = nitro.hooks as unknown as { hook: (name: 'auth:frigear:login', handler: (ctx: UsersTermsLoginContext) => Promise<void>) => void }
  hooks.hook('auth:frigear:login', async (ctx) => {
    try {
      await storeFrigearTermsClaim(ctx)
    }
    catch (error) {
      console.error(`[users] Could not record the terms claim of user ${ctx.user.id}.`, error)
    }
  })
  nitro.hooks.hook('users:deleted', async (ctx: UserDeletedContext) => {
    try {
      await usersDeleteTermsHistory(ctx.userId)
    }
    catch (error) {
      console.error(`[users] Could not remove the terms history of the deleted user ${ctx.userId}.`, error)
    }
  })
})
