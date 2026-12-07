import { addServerHandler, createResolver, defineNuxtModule } from 'nuxt/kit'
import { extendWidgets } from '@frigear-nu/widget/utils'
import { extendUsersAdmin } from '@frigear-nu/users/utils'

/** The photo opt-out export of an operation's crew (`server/volunteer-profile/media-opt-outs.get.ts`). */
export const MEDIA_OPT_OUTS_ROUTE = '/api/admin/crew/operations/:operationId/media-opt-outs'

// Frigear's volunteer profile on a user (the people number in the volunteer system and the photo and tagging opt-outs,
// `server/db/extend.sqlite.ts`): the website's own, not a package's. The hooks are in `server/plugins/volunteer-profile.ts`
// and the self-service route in `server/api/account/volunteer-profile.patch.ts`; this adds the staff routes and the
// cards the packages leave room for.
export default defineNuxtModule({
  meta: { name: 'volunteer-profile' },
  async setup(_options, nuxt) {
    const resolver = createResolver(import.meta.url)
    const component = (name: string) => resolver.resolve(`../app/volunteer-profile/${name}.vue`)

    // The account profile page: the people number, then the photo and tagging choices (above the terms, 50).
    extendWidgets(nuxt, 'account.profile', { id: 'website.people-number', component: component('AccountPeopleNumber'), order: 10 })
    extendWidgets(nuxt, 'account.profile', { id: 'website.media-opt-outs', component: component('AccountMediaOptOuts'), order: 20 })

    // The admin user page: staff set the people number and see the opt-outs (only the user changes those); the users
    // list filters by opt-out.
    await extendUsersAdmin(nuxt, {
      routes: [{ method: 'patch', path: 'volunteer-profile', handler: resolver.resolve('../server/volunteer-profile/admin-user.patch.ts') }],
      aside: { id: 'website.people-number', component: component('AdminUserPeopleNumber'), order: 10 },
      filter: { id: 'website.media-opt-outs', component: component('AdminUsersMediaFilter'), order: 10 },
    })
    await extendUsersAdmin(nuxt, {
      aside: { id: 'website.media-opt-outs', component: component('AdminUserMediaOptOuts'), order: 20 },
    })

    // An operation's crew: the CSV of everyone taking part who opted out, from the Crew tab's toolbar.
    addServerHandler({ route: MEDIA_OPT_OUTS_ROUTE, method: 'get', handler: resolver.resolve('../server/volunteer-profile/media-opt-outs.get.ts') })
    extendWidgets(nuxt, 'crew.admin.actions', { id: 'website.media-opt-outs-export', component: component('CrewMediaOptOutsExport'), order: 10, permission: 'crew:pii' })
  },
})
