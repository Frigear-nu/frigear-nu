import type { DashboardItem } from '@frigear-nu/dashboard/types'
import { oauthAccess } from './access'

/**
 * The items the OAuth server adds to a dashboard (the signed-in hub's by default): "Your apps", the applications the
 * user may sign in to, first and across the whole grid. `resolve` turns a path relative to `module.ts` into an absolute
 * one. Kept apart from the module so a test can check them without a Nuxt build.
 */
export function oauthDashboardItems(resolve: (path: string) => string): DashboardItem[] {
  return [
    {
      id: 'oauth-server.apps',
      component: resolve('./runtime/app/dashboard/OAuthAppsWidget.vue'),
      title: 'Your apps',
      titleKey: 'oauthServer.dashboard.apps',
      icon: 'i-lucide-app-window',
      order: 5,
      // Across the grid; down to half of it when it has to share a row.
      size: { cols: 4, minCols: 2 },
      platforms: ['web'],
      // Most users have no applications: the item joins the grid only once it has some, instead of flashing.
      optional: true,
      // Implicit: every signed-in user sees their own applications.
      permission: oauthAccess.permissions.read,
    },
  ]
}
