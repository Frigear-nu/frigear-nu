// Build-time utils, safe to import from another module's `setup()` (no `@nuxt/kit` import).
export { extendDashboard, getDashboardItems } from './dashboard'
export { extendHubDashboard, resolveHubDashboardName } from './hub'
export type { ExtendHubDashboardOptions } from './hub'
export { dashboardArea, resolveDashboardRegistry } from '../shared/registry'
export {
  applyLayout,
  emptyLayout,
  filterByPlatform,
  hideItem,
  isOnPlatform,
  minimalOrder,
  moveItem,
  normalizeLayout,
  orderItems,
  pruneLayout,
  resetLayout,
  setItemSettings,
  setItemSize,
  showItem,
  toggleCollapsed,
} from '../shared/layout'
export { DASHBOARD_TRACKS, layoutDashboard, packDashboard, packRowTemplate, resolveItemSize } from '../shared/pack'
export type { DashboardColumns, DashboardItemSize, PackItem, PackPlacement } from '../shared/pack'
export type {
  DashboardExtendContext,
  DashboardItem,
  DashboardItemCondition,
  DashboardItemLink,
  DashboardItemSizeOverride,
  DashboardLayout,
  DashboardPlatform,
  DashboardRegistryEntry,
} from '../../types'
