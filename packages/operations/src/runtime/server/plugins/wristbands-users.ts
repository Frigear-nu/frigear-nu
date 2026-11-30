// A deleted user's wristbands go with them (`users:deleted` of `@frigear-nu/users`): the table has no foreign key.
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('users:deleted', async (ctx) => {
    try {
      await deleteOperationWristbandsOf({ userId: ctx.userId })
    }
    catch (error) {
      console.error('[operations] the wristbands of a deleted user could not be removed', error)
    }
  })
})
