import type { DashboardItem } from '@frigear-nu/dashboard/types'
import { activityAccess } from './access'

/**
 * "What's happening" on the signed-in hub (`extendHubDashboard`): the viewer's own feed, across the grid. Most people
 * have nothing in it at first, so it joins the grid only once it has something (`optional`). `resolve` turns a path
 * relative to `module.ts` into an absolute one. Kept apart from the module so a test can check it without a Nuxt build.
 */
export function activityHubItems(resolve: (path: string) => string): DashboardItem[] {
  return [
    {
      id: 'activity.feed',
      component: resolve('./runtime/app/widgets/HubActivity.vue'),
      title: 'What\'s happening',
      titleKey: 'activity.hub.title',
      order: 30,
      size: { cols: 2, minCols: 1, maxCols: 4, rows: 2 },
      optional: true,
    },
  ]
}

/** "Recent activity" on the admin dashboard (`extendAdminDashboard`): the whole feed, for `activity:read`. */
export function activityAdminWidget(resolve: (path: string) => string) {
  return {
    id: 'activity-recent',
    component: resolve('./runtime/app/widgets/RecentActivity.vue'),
    title: 'Recent activity',
    titleKey: 'activity.admin.title',
    icon: 'i-lucide-history',
    order: 25,
    size: { cols: 2, minCols: 1, maxCols: 4, rows: 2 },
    permission: activityAccess.permissions.read,
  }
}
