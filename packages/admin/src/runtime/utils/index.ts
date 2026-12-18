import type { Nuxt } from '@nuxt/schema'
import { extendMenu } from '@frigear-nu/menu/utils'
import type { MenuItem } from '@frigear-nu/menu/utils'
import { extendWidgets } from '@frigear-nu/widget/utils'
import type { WidgetDefinition, WidgetSize } from '@frigear-nu/widget/utils'

/**
 * The path of an admin page below the configured admin base (`admin.settings.base`, `/admin` by default):
 * `adminRoute(nuxt, 'events', ':id')` is `/admin/events/:id`. Module defaults use it so they follow the host's base.
 */
export const adminRoute = (nuxt: Nuxt, ...segments: string[]) => {
  const base = (nuxt.options as { admin?: { settings?: { base?: string } } }).admin?.settings?.base ?? '/admin'
  return [base.replace(/\/+$/, ''), ...segments].join('/')
}

export const ADMIN_NAV_MENU = 'admin.nav'

/**
 * The sidebar groups, as menu paths: Overview (the dashboard), Manage (the modules' pages, the `admin.nav` root)
 * and Settings. Runtime menu sources register with `extendMenuItem(ADMIN_NAV_GROUPS.settings, item)`.
 */
export const ADMIN_NAV_GROUPS = {
  overview: 'admin.nav.overview',
  manage: 'admin.nav',
  settings: 'admin.nav.settings',
} as const

export type AdminNavGroup = keyof typeof ADMIN_NAV_GROUPS
export const ADMIN_DASHBOARD_AREA = 'admin.dashboard'
/** The stat row above the dashboard content. */
export const ADMIN_DASHBOARD_TOP_AREA = 'admin.dashboard.top'
/** The narrow column next to the main dashboard content. */
export const ADMIN_DASHBOARD_SIDE_AREA = 'admin.dashboard.side'
/** The `@frigear-nu/dashboard` dashboard drawn at `/admin` when that module is installed. */
export const ADMIN_DASHBOARD = 'admin'

export { adminAttentionTemplate, extendAdminAttention, getAdminAttention } from './attention'
export type { AdminAttentionItem } from './attention'
export { ADMIN_SEARCH_DEFAULT_ORDER, ADMIN_SEARCH_GROUP_ORDER, ADMIN_SEARCH_MENU, adminSearchTemplate, extendAdminSearch, getAdminSearch, registerAdminSearch } from './search'
export type { AdminSearchContext, AdminSearchDefinition, AdminSearchItem, AdminSearchQueryContext, AdminSearchSource } from './search'

export type AdminDashboardPosition = 'top' | 'main' | 'side'

const DASHBOARD_AREAS: Record<AdminDashboardPosition, string> = {
  top: ADMIN_DASHBOARD_TOP_AREA,
  main: ADMIN_DASHBOARD_AREA,
  side: ADMIN_DASHBOARD_SIDE_AREA,
}

/**
 * The size an admin widget gets on the dashboard when it sets none: where its area put it, in the four-column grid.
 * Stats are one row tall and the lists two, so the stats share a compact first row and the lists pair up below them
 * (`packDashboard` never puts a taller item beside a shorter one that came first). A widget that sets a `size` without
 * `rows` still gets the height of its position.
 */
export const ADMIN_DASHBOARD_SIZES: Record<AdminDashboardPosition, WidgetSize> = {
  top: { cols: 1, maxCols: 4, rows: 1 },
  main: { cols: 2, minCols: 1, maxCols: 4, rows: 2 },
  side: { cols: 2, minCols: 1, maxCols: 4, rows: 2 },
}

/** An admin dashboard widget: a widget with the title the dashboard's frame shows (`@frigear-nu/dashboard`). */
export type AdminDashboardWidget = WidgetDefinition & {
  /** Plain fallback title. */
  title?: string
  /** i18n key of the title. */
  titleKey?: string
  /**
   * A Nuxt UI icon before the title in the dashboard's frame (`@frigear-nu/dashboard`). Give one to lists, not to stats:
   * a `StatCard` shows its own icon.
   */
  icon?: string
}

const DASHBOARD_MODULE = '@frigear-nu/dashboard'
const isDashboardInstalled = (nuxt: Nuxt) => nuxt.options._installedModules?.some(({ meta }) => meta?.name === DASHBOARD_MODULE)
  || nuxt.options.modules.some(entry => (Array.isArray(entry) ? entry[0] : entry) === DASHBOARD_MODULE)

/**
 * A widget as an item of the `admin` dashboard: the size of its position unless it sets one (and the height of its
 * position unless it sets `size.rows`), and `framed` when titled.
 */
export function toAdminDashboardItem(widget: AdminDashboardWidget, position: AdminDashboardPosition = 'main'): AdminDashboardWidget {
  const defaults = ADMIN_DASHBOARD_SIZES[position]
  const sized = widget.size
    ? { ...widget, size: { rows: defaults.rows, ...widget.size } }
    : widget.span ? widget : { ...widget, size: { ...defaults } }
  // The dashboard's frame shows the title above the widget, so the widget leaves its own heading out.
  return widget.title || widget.titleKey ? { ...sized, props: { ...widget.props, framed: true } } : sized
}

/**
 * Adds entries to the admin sidebar (the `admin.nav` menu of `@frigear-nu/menu`), into `group` (default `manage`).
 * Call from a module's `setup()`.
 */
export const extendAdminNav = (nuxt: Nuxt, items: MenuItem | MenuItem[], group: AdminNavGroup = 'manage') =>
  extendMenu(nuxt, ADMIN_NAV_GROUPS[group], items)

/**
 * Adds widgets to the admin dashboard. Call from a module's `setup()`.
 *
 * With `@frigear-nu/dashboard` installed, `/admin` is the dashboard `admin` and each widget becomes one of its items:
 * `position` only sets its default `size` (`ADMIN_DASHBOARD_SIZES`), unless it sets `size` or `span` itself (a `size`
 * without `rows` still gets its position's height: stats one row, lists two, so the stats keep a row of their own). Give it a
 * `title` (or `titleKey`): the dashboard shows the title above the widget, and the widget gets the prop `framed: true`
 * to leave its own heading out. All positions share one `order` there, so keep stats first (below 20).
 *
 * Without it `/admin` has three areas of `@frigear-nu/widget`, and `position` picks one: `top` is the stat row (use
 * `StatCard`), `main` the content column (the default), `side` the narrow column.
 */
export function extendAdminDashboard(nuxt: Nuxt, widgets: AdminDashboardWidget | AdminDashboardWidget[], position: AdminDashboardPosition = 'main') {
  const list = Array.isArray(widgets) ? widgets : [widgets]
  // Dashboard adds them once every module is set up (`dashboard:extend`, only when it is installed), so the order of the
  // modules does not matter, and Admin needs no dependency on it (that would close a workspace cycle).
  const hooks = nuxt.hooks as unknown as { hook: (name: 'dashboard:extend', fn: (extend: (name: string, items: AdminDashboardWidget[]) => void) => void) => void }
  hooks.hook('dashboard:extend', extend => extend(ADMIN_DASHBOARD, list.map(widget => toAdminDashboardItem(widget, position))))
  // The areas, unless Dashboard is already known to be installed (it may still come later, as another module's dependency).
  if (!isDashboardInstalled(nuxt)) {
    extendWidgets(nuxt, DASHBOARD_AREAS[position], list.map(({ title: _title, titleKey: _titleKey, icon: _icon, ...widget }) => widget))
  }
}
