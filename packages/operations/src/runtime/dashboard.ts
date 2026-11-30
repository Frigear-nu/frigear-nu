import type { DashboardItem } from '@frigear-nu/dashboard/types'
import { operationWristbandsAccess, operationsAccess } from './access'

/** The dashboard operations adds its items to when `@frigear-nu/dashboard` is installed. */
export const OPERATIONS_DASHBOARD = 'crew.home'

/**
 * The items operations adds to `crew.home`. `resolve` turns a path relative to `module.ts` into an absolute one. Kept
 * apart from the module so a test can register them without a Nuxt build.
 */
export function operationsDashboardItems(resolve: (path: string) => string): DashboardItem[] {
  return [
    {
      id: 'operations.upcoming',
      component: resolve('./runtime/app/dashboard/UpcomingOperations.vue'),
      title: 'Upcoming operations',
      titleKey: 'operations.dashboard.upcoming',
      order: 50,
      permission: operationsAccess.permissions.read,
    },
  ]
}

/** The wristband item operations adds to `crew.home` with `@frigear-nu/users`: "My wristband", for people who wear one. */
export function operationsWristbandDashboardItems(resolve: (path: string) => string): DashboardItem[] {
  return [
    {
      id: 'operations.wristband',
      component: resolve('./runtime/app/dashboard/MyWristband.vue'),
      title: 'My wristband',
      titleKey: 'operations.dashboard.wristband',
      order: 45,
      // Most people have no band: the item joins the grid only once it has one, instead of flashing.
      optional: true,
      permission: operationWristbandsAccess.permissions.me,
    },
  ]
}
