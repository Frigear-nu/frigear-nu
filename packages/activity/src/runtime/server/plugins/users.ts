// A deleted user (`users:deleted` of `@frigear-nu/users`) is forgotten: the entries about them go, the ones they did
// lose their actor. The tables have no foreign key to `users`.
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('users:deleted', async (ctx) => {
    try {
      await activityForgetUser(ctx.userId)
    }
    catch (error) {
      console.error('[activity] the entries of a deleted user could not be removed', error)
    }
  })
})
