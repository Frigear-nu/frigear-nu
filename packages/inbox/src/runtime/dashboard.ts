import type { DashboardItem } from '@frigear-nu/dashboard/types'
import { inboxAccess } from './access'

/** The dashboard inbox adds its items to by default (`settings.dashboard`), and the hub's too (`extendHubDashboard`). */
export const INBOX_DASHBOARD = 'crew.home'

/**
 * "Unassigned" and "Assigned to me" for staff who answer the inbox; they render nothing for anyone without a mailbox.
 * Two stat cards of half a row (a quarter when that fills the row), side by side; the item's title is their heading. `resolve` turns a path relative to `module.ts` into an absolute one.
 * Kept apart from the module so a test can register them without a Nuxt build.
 */
export function inboxDashboardItems(resolve: (path: string) => string): DashboardItem[] {
  return [
    {
      id: 'inbox.unassigned',
      component: resolve('./runtime/app/dashboard/InboxUnassigned.vue'),
      title: 'Unassigned messages',
      titleKey: 'inbox.dashboard.unassigned',
      icon: 'i-lucide-inbox',
      // Most people read no mailbox: the item only joins the grid once it has a count to show.
      optional: true,
      order: 80,
      size: { cols: 2, minCols: 1, maxCols: 4 },
      platforms: ['web'],
      permission: inboxAccess.permissions.read,
    },
    {
      id: 'inbox.mine',
      component: resolve('./runtime/app/dashboard/InboxMine.vue'),
      title: 'Assigned to me',
      titleKey: 'inbox.dashboard.mine',
      icon: 'i-lucide-user-check',
      optional: true,
      order: 81,
      size: { cols: 2, minCols: 1, maxCols: 4 },
      platforms: ['web'],
      permission: inboxAccess.permissions.read,
    },
  ]
}
