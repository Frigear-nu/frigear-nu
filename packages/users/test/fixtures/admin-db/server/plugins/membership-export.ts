// Stands in for `@frigear-nu/subscriptions`, which offers the members export link on the users list.
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('users:admin:membership-filter', (ctx) => {
    ctx.exportUrl = '/api/test/members-export'
  })
})
