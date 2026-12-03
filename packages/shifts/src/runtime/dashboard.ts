import type { DashboardItem } from '@frigear-nu/dashboard/types'
import { shiftsAccess } from './access'

/** The dashboard shifts adds its items to when `@frigear-nu/dashboard` is installed (and the hub's, `extendHubDashboard`). */
export const SHIFTS_DASHBOARD = 'crew.home'

/**
 * The items shifts adds to `crew.home` and the hub. `resolve` turns a path relative to `module.ts` into an absolute one. Kept apart
 * from the module so a test can register them without a Nuxt build.
 */
export function shiftsDashboardItems(resolve: (path: string) => string): DashboardItem[] {
  return [
    {
      id: 'shifts.next',
      component: resolve('./runtime/app/dashboard/NextShift.vue'),
      title: 'My next shift',
      titleKey: 'shifts.dashboard.next',
      icon: 'i-lucide-calendar-clock',
      order: 20,
      // The shift's time, team and place, and a button to its pass.
      size: { cols: 2, minCols: 1, maxCols: 4 },
      permission: shiftsAccess.permissions.read,
    },
    {
      id: 'shifts.on-now',
      component: resolve('./runtime/app/dashboard/TeamOnNow.vue'),
      title: 'My team on shift now',
      titleKey: 'shifts.dashboard.onNow',
      icon: 'i-lucide-users',
      order: 30,
      // A row per team with a lead badge and the names of who is on.
      size: { cols: 2, minCols: 1, maxCols: 4 },
      permission: shiftsAccess.permissions.read,
    },
    {
      id: 'shifts.swaps',
      component: resolve('./runtime/app/dashboard/OpenSwaps.vue'),
      title: 'Open swaps',
      titleKey: 'shifts.dashboard.swaps',
      icon: 'i-lucide-repeat',
      order: 40,
      size: { cols: 1, maxCols: 4 },
      permission: shiftsAccess.permissions.read,
    },
  ]
}
