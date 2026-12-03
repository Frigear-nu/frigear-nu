import type { DashboardItem } from '@frigear-nu/dashboard/types'
import { eventsAccess } from './access'

/**
 * The items events adds to the signed-in hub's dashboard (`extendHubDashboard`). `resolve` turns a path relative to
 * `module.ts` into an absolute one. Kept apart from the module so a test can register them without a Nuxt build.
 */
export function eventsHubDashboardItems(resolve: (path: string) => string): DashboardItem[] {
  return [
    {
      id: 'events.next-ticket',
      component: resolve('./runtime/app/dashboard/MyNextTicket.vue'),
      title: 'My next ticket',
      titleKey: 'events.dashboard.nextTicket',
      icon: 'i-lucide-ticket',
      // Beside "My crew status" (10), before the shift items: the two tall cards share a row.
      order: 15,
      // The event's date, name and ticket type, with a button to the ticket (or to pay for it).
      size: { cols: 2, minCols: 1, maxCols: 4 },
      // Most people hold no ticket for an upcoming event: the item only joins the grid when there is one.
      optional: true,
      permission: eventsAccess.permissions['tickets:read'],
    },
  ]
}
