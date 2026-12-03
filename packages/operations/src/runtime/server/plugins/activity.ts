// Loads the `activity:scopes:resolve` hook's type: the plugin is only registered with `@frigear-nu/activity` installed.
import type {} from '@frigear-nu/activity'

// Operations' answer to who sees what in the activity feed (`@frigear-nu/activity`): the operations a user takes part
// in (`operationsParticipationOf`, which crew answers), as `operation:<id>` scopes.
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('activity:scopes:resolve', async (ctx) => {
    // `operationsParticipationOf` fails closed itself (no operations); this keeps a throw out of the other providers.
    try {
      for (const id of await operationsParticipationOf(ctx.event, ctx.user.id)) ctx.scopes.add(`operation:${id}`)
    }
    catch (error) {
      console.error('[operations] the operations of a user could not be read for the activity feed; operations adds none', error)
    }
  })
})
