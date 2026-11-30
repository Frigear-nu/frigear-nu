import { createResolver } from '@nuxt/kit'
import AdminModule from '../../../src/module'
import { extendAdminDashboard } from '../../../src/runtime/utils'
// Not a dependency of Admin (it would close a workspace cycle), so loaded from its source.
import DashboardModule from '../../../../dashboard/src/module'

const { resolve } = createResolver(import.meta.url)

// The app defines its own `admin` layout: it replaces the module's, while the module's route rule still applies it.
// Without @frigear-nu/authorization the area is unguarded, so the guard is switched off explicitly.
// With @frigear-nu/dashboard, set up after the module that adds the widget: `/admin` is the dashboard `admin` all the same.
export default defineNuxtConfig({
  modules: [
    '@nuxt/ui',
    AdminModule,
    (_options, nuxt) => extendAdminDashboard(nuxt, { id: 'host-stat', component: resolve('./widgets/HostStat.vue'), title: 'Host stat', order: 1 }, 'top'),
    DashboardModule,
  ],
  runtimeConfig: { session: { password: 'a-test-only-session-password-at-least-32-chars' } },
  admin: { settings: { permission: false } },
})
