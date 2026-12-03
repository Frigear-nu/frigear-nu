import type { AdminDashboardWidget } from '@frigear-nu/admin/utils'
import type { DashboardItem } from '@frigear-nu/dashboard/types'
import { activityAccess } from './access'

/**
 * "About you" on the signed-in hub (`extendHubDashboard`): what was done to the viewer. Most people have nothing in it,
 * so it joins the grid only once it has something (`optional`), and it is as tall as its lines. `resolve` turns a path
 * relative to `module.ts` into an absolute one. Kept apart from the module so a test can check it without a Nuxt build.
 */
export function activityHubItems(resolve: (path: string) => string): DashboardItem[] {
  return [
    {
      id: 'activity.feed',
      component: resolve('./runtime/app/widgets/HubActivity.vue'),
      title: 'About you',
      titleKey: 'activity.hub.title',
      icon: 'i-lucide-bell',
      order: 30,
      size: { cols: 2, minCols: 1, maxCols: 4 },
      optional: true,
    },
  ]
}

/** "Recent activity" on the admin dashboard (`extendAdminDashboard`): every feed entry, for `activity:admin`. */
export function activityAdminWidget(resolve: (path: string) => string): AdminDashboardWidget {
  return {
    id: 'activity-recent',
    component: resolve('./runtime/app/widgets/RecentActivity.vue'),
    title: 'Recent activity',
    titleKey: 'activity.admin.title',
    icon: 'i-lucide-history',
    order: 25,
    size: { cols: 2, minCols: 1, maxCols: 4, rows: 2 },
    permission: activityAccess.permissions.admin,
  }
}
