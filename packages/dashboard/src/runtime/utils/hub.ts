import type { Nuxt } from '@nuxt/schema'
import type { DashboardExtendContext, DashboardItem, ModuleOptions } from '../../types'
import { HUB_DEFAULTS } from '../shared/hub'

/**
 * The name of the dashboard the signed-in hub renders (`dashboard.settings.home.dashboard`, `home` by default), read
 * from the app's options so it works from a module set up before the dashboard. It does not say whether there is a hub
 * at all (that is `resolveDashboardHubPath` of `@frigear-nu/module-kit/utils`): to add items to the hub, use
 * `extendHubDashboard`, which decides that once every module is set up.
 */
export function resolveHubDashboardName(nuxt: Nuxt): string {
  const options = (nuxt.options as { dashboard?: false | ModuleOptions }).dashboard
  return (options && options.settings?.home?.dashboard) || HUB_DEFAULTS.dashboard
}

export interface ExtendHubDashboardOptions {
  /**
   * Adds nothing when the hub renders this dashboard, for a module that already adds the same items there (`crew.home`
   * of an app whose hub shows it, `settings.home.dashboard: 'crew.home'`).
   */
  except?: string
}

/**
 * Adds items to the dashboard of the signed-in hub (`/dashboard`), when there is one: `@frigear-nu/dashboard` and
 * `@frigear-nu/auth` are installed and `settings.pages.home` is not `false`. Decided once every module is set up
 * (`dashboard:extend`), so the order of the modules does not matter; without Dashboard nothing happens. The items are
 * the same as for `extendDashboard`, and a layout is saved per dashboard, so the hub's is apart from any other.
 *
 * ```ts
 * import { extendDashboard, extendHubDashboard } from '@frigear-nu/dashboard/utils'
 *
 * const items = shiftsDashboardItems(path => resolver.resolve(path))
 * extendDashboard(nuxt, 'crew.home', items)
 * extendHubDashboard(nuxt, items, { except: 'crew.home' })
 * ```
 */
export function extendHubDashboard(nuxt: Nuxt, items: DashboardItem | DashboardItem[], options: ExtendHubDashboardOptions = {}): void {
  const hooks = nuxt.hooks as unknown as {
    hook: (name: 'dashboard:extend', fn: (extend: (name: string, items: DashboardItem | DashboardItem[]) => void, context?: DashboardExtendContext) => void) => void
  }
  hooks.hook('dashboard:extend', (extend, context) => {
    const name = context?.hub
    if (name && name !== options.except) extend(name, items)
  })
}
