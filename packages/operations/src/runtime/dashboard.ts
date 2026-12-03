import type { DashboardItem } from '@frigear-nu/dashboard/types'
import { operationWristbandsAccess, operationsAccess } from './access'

/** The dashboard operations adds its items to when `@frigear-nu/dashboard` is installed (and the hub's, `extendHubDashboard`). */
export const OPERATIONS_DASHBOARD = 'crew.home'

/**
 * The items operations adds to `crew.home` and the hub. `resolve` turns a path relative to `module.ts` into an absolute one. Kept
 * apart from the module so a test can register them without a Nuxt build.
 */
export function operationsDashboardItems(resolve: (path: string) => string): DashboardItem[] {
  return [
    {
      id: 'operations.upcoming',
      component: resolve('./runtime/app/dashboard/UpcomingOperations.vue'),
      title: 'Upcoming operations',
      titleKey: 'operations.dashboard.upcoming',
      icon: 'i-lucide-tent',
      order: 50,
      // A short list of operations with their dates.
      size: { cols: 1, maxCols: 2 },
      permission: operationsAccess.permissions.read,
    },
  ]
}

/** The wristband item operations adds to `crew.home` and the hub with `@frigear-nu/users`: "My wristband", for people who wear one. */
export function operationsWristbandDashboardItems(resolve: (path: string) => string): DashboardItem[] {
  return [
    {
      id: 'operations.wristband',
      component: resolve('./runtime/app/dashboard/MyWristband.vue'),
      title: 'My wristband',
      titleKey: 'operations.dashboard.wristband',
      icon: 'i-lucide-nfc',
      order: 45,
      // Most people have no band: the item joins the grid only once it has one, instead of flashing.
      optional: true,
      // A band or two: the operation and the number.
      size: { cols: 1, maxCols: 2 },
      permission: operationWristbandsAccess.permissions.me,
    },
  ]
}
