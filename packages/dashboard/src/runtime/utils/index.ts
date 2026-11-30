// Build-time utils, safe to import from another module's `setup()` (no `@nuxt/kit` import).
export { extendDashboard, getDashboardItems } from './dashboard'
export { resolveHubDashboardName } from './hub'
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
export { packDashboard, packRowTemplate, resolveItemSize } from '../shared/pack'
export type { DashboardItemSize, PackItem, PackPlacement } from '../shared/pack'
export type {
  DashboardItem,
  DashboardItemCondition,
  DashboardItemSizeOverride,
  DashboardLayout,
  DashboardPlatform,
  DashboardRegistryEntry,
} from '../../types'
