import type { DashboardItem } from '@frigear-nu/dashboard/types'
import { crewAccess } from './access'

/**
 * The dashboard crew adds its items to, and renders in the Overview tab of its home page (`/dashboard/crew`). The items
 * go on the signed-in hub's dashboard too (`extendHubDashboard`).
 */
export const CREW_DASHBOARD = 'crew.home'

/**
 * The items crew adds to `crew.home` and the hub. `resolve` turns a path relative to `module.ts` into an absolute one. Kept apart
 * from the module so a test can register them without a Nuxt build.
 */
export function crewDashboardItems(resolve: (path: string) => string): DashboardItem[] {
  return [
    {
      id: 'crew.status',
      component: resolve('./runtime/app/dashboard/CrewStatus.vue'),
      title: 'My crew status',
      titleKey: 'crew.dashboard.status',
      icon: 'i-lucide-hand-heart',
      order: 10,
      // A short list of operations with a status badge each.
      size: { cols: 2, minCols: 1, maxCols: 4 },
      permission: crewAccess.permissions.read,
    },
  ]
}
