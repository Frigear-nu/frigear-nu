// Loads the `activity:scopes:resolve` hook's type: the plugin is only registered with `@frigear-nu/activity` installed.
import type {} from '@frigear-nu/activity'

// Teams' answer to who sees what in the activity feed (`@frigear-nu/activity`): the teams a user holds a role on,
// explicit or mapped (`resolveAllTeamRoles`), as `team:<id>` scopes.
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('activity:scopes:resolve', async (ctx) => {
    // The user comes from `ctx.user`, never from the session: bearer requests have none.
    try {
      for (const grant of await resolveAllTeamRoles(ctx.event, ctx.user.id)) ctx.scopes.add(`team:${grant.teamId}`)
    }
    catch (error) {
      // Fail closed: without the user's teams the feed shows them less, never more.
      console.error('[teams] the teams of a user could not be read for the activity feed; teams adds none', error)
    }
  })
})
