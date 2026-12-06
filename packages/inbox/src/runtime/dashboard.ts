import type { DashboardItem } from '@frigear-nu/dashboard/types'
import { inboxAccess } from './access'

/** The dashboard inbox adds its items to by default (`settings.dashboard`), and the hub's too (`extendHubDashboard`). */
export const INBOX_DASHBOARD = 'crew.home'

/**
 * "Inbox" for staff who answer the inbox: the threads nobody has and those assigned to the viewer, side by side. It
 * renders nothing for anyone without a mailbox. Half a row (a quarter when that fills the row, the full row when alone);
 * the item's title is its heading. `resolve` turns a path relative to `module.ts` into an absolute one.
 * Kept apart from the module so a test can register them without a Nuxt build.
 */
export function inboxDashboardItems(resolve: (path: string) => string): DashboardItem[] {
  return [
    {
      id: 'inbox.summary',
      component: resolve('./runtime/app/dashboard/InboxSummary.vue'),
      title: 'Inbox',
      titleKey: 'inbox.dashboard.title',
      icon: 'i-lucide-inbox',
      // Most people read no mailbox: the item only joins the grid once it has counts to show.
      optional: true,
      order: 80,
      size: { cols: 2, minCols: 1, maxCols: 4 },
      platforms: ['web'],
      permission: inboxAccess.permissions.read,
    },
  ]
}
