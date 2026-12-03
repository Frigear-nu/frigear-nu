import type { DashboardItem } from '@frigear-nu/dashboard/types'
import { teamsAccess } from './access'

/** The dashboard teams adds its items to when `@frigear-nu/dashboard` is installed (and the hub's, `extendHubDashboard`). */
export const TEAMS_DASHBOARD = 'crew.home'

/**
 * The items teams adds to `crew.home` and the hub. `resolve` turns a path relative to `module.ts` into an absolute one. Kept apart
 * from the module so a test can register them without a Nuxt build.
 */
export function teamsDashboardItems(resolve: (path: string) => string): DashboardItem[] {
  return [
    {
      id: 'teams.mine',
      component: resolve('./runtime/app/dashboard/MyTeams.vue'),
      title: 'My teams',
      titleKey: 'teams.dashboard.mine',
      icon: 'i-lucide-users-round',
      order: 60,
      // A row per team with its role badges.
      size: { cols: 2, minCols: 1, maxCols: 4 },
      permission: teamsAccess.permissions.read,
    },
  ]
}
