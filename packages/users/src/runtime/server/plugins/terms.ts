import type { UserDeletedContext } from '../../../types'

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
  nitro.hooks.hook('users:deleted', async (ctx: UserDeletedContext) => {
    try {
      await usersDeleteTermsHistory(ctx.userId)
    }
    catch (error) {
      console.error(`[users] Could not remove the terms history of the deleted user ${ctx.userId}.`, error)
    }
  })
})
