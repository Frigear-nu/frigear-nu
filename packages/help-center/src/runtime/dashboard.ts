import type { DashboardItem } from '@frigear-nu/dashboard/types'
import { helpCenterAccess } from './access'

/** The dashboard help center adds its item to when `@frigear-nu/dashboard` is installed (and the hub's, `extendHubDashboard`). */
export const HELP_CENTER_DASHBOARD = 'crew.home'

/**
 * The items help center adds to `crew.home` and the hub: the summary of the person's onboarding checklists, the same
 * component as the `account.overview` widget (which stays). On a dashboard it gets `framed`: the item's title is the
 * heading, so the card shows none of its own. `resolve` turns a path relative to `module.ts` into an absolute one. Kept apart
 * from the module so a test can register them without a Nuxt build.
 */
export function helpCenterDashboardItems(resolve: (path: string) => string): DashboardItem[] {
  return [
    {
      id: 'help-center.onboarding',
      component: resolve('./runtime/app/widgets/OnboardingSummary.vue'),
      title: 'Your onboarding',
      titleKey: 'helpCenter.dashboard.onboarding',
      icon: 'i-lucide-list-checks',
      order: 70,
      props: { framed: true },
      // A stat card: half a row, or a quarter when that fills the row.
      size: { cols: 2, minCols: 1, maxCols: 4 },
      // Nothing to show without a checklist with required articles: the item stays out of the grid then.
      optional: true,
      permission: helpCenterAccess.permissions.read,
    },
  ]
}
