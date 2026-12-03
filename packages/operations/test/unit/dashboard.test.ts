import { describe, expect, it, vi } from 'vitest'
import type { Nuxt } from '@nuxt/schema'
import { extendDashboard, getDashboardItems } from '@frigear-nu/dashboard/utils'
import { OPERATIONS_DASHBOARD, operationsDashboardItems, operationsWristbandDashboardItems } from '../../src/runtime/dashboard'

// The items register on `crew.home` through `extendDashboard`, without a Nuxt build: a stand-in `nuxt` collects them.
// The module adds the same items to the hub's dashboard (`extendHubDashboard`, tested in @frigear-nu/dashboard).
type Widget = { id: string, order?: number, permission?: string, component: string, size?: object, props?: object }
const createNuxt = () => ({ options: {}, callHook: vi.fn() }) as unknown as Nuxt & { options: { widgets?: { _extensions?: Record<string, Widget[]> } } }

describe('operations dashboard items', () => {
  it('registers operations.upcoming on crew.home', () => {
    const nuxt = createNuxt()
    extendDashboard(nuxt, OPERATIONS_DASHBOARD, operationsDashboardItems(path => `/abs/${path}`))
    expect(OPERATIONS_DASHBOARD).toBe('crew.home')
    expect(getDashboardItems(nuxt)['crew.home']).toEqual([
      { id: 'operations.upcoming', title: 'Upcoming operations', titleKey: 'operations.dashboard.upcoming', icon: 'i-lucide-tent' },
    ])
    const widgets = nuxt.options.widgets?._extensions?.['dashboard.crew.home'] ?? []
    expect(widgets.map(widget => [widget.id, widget.permission])).toEqual([
      ['operations.upcoming', 'operations:read'],
    ])
    // Sized for the four-column grid of `crew.home` and the hub.
    expect(widgets.map(widget => widget.size)).toEqual([{ cols: 1, maxCols: 2 }])
    // Every component is a file of this module, found through the resolver.
    expect(widgets.every(widget => widget.component.startsWith('/abs/./runtime/app/'))).toBe(true)
  })

  it('registers the optional operations.wristband item for people who wear a band', () => {
    const nuxt = createNuxt()
    extendDashboard(nuxt, OPERATIONS_DASHBOARD, operationsWristbandDashboardItems(path => `/abs/${path}`))
    expect(getDashboardItems(nuxt)['crew.home']).toEqual([
      { id: 'operations.wristband', title: 'My wristband', titleKey: 'operations.dashboard.wristband', icon: 'i-lucide-nfc', optional: true },
    ])
    const widgets = nuxt.options.widgets?._extensions?.['dashboard.crew.home'] ?? []
    expect(widgets.map(widget => [widget.id, widget.permission, widget.size])).toEqual([['operations.wristband', 'operation-wristbands:me', { cols: 1, maxCols: 2 }]])
  })
})
