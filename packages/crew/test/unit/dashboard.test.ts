import { describe, expect, it, vi } from 'vitest'
import type { Nuxt } from '@nuxt/schema'
import { extendDashboard, getDashboardItems } from '@frigear-nu/dashboard/utils'
import { CREW_DASHBOARD, crewDashboardItems } from '../../src/runtime/dashboard'

// The items register on `crew.home` through `extendDashboard`, without a Nuxt build: a stand-in `nuxt` collects them.
// The module adds the same items to the hub's dashboard (`extendHubDashboard`, tested in @frigear-nu/dashboard).
type Widget = { id: string, order?: number, permission?: string, component: string, size?: object, props?: object }
const createNuxt = () => ({ options: {}, callHook: vi.fn() }) as unknown as Nuxt & { options: { widgets?: { _extensions?: Record<string, Widget[]> } } }

describe('crew dashboard items', () => {
  it('registers crew.status on crew.home', () => {
    const nuxt = createNuxt()
    extendDashboard(nuxt, CREW_DASHBOARD, crewDashboardItems(path => `/abs/${path}`))
    expect(CREW_DASHBOARD).toBe('crew.home')
    expect(getDashboardItems(nuxt)['crew.home']).toEqual([
      { id: 'crew.status', title: 'My crew status', titleKey: 'crew.dashboard.status', icon: 'i-lucide-hand-heart' },
    ])
    const widgets = nuxt.options.widgets?._extensions?.['dashboard.crew.home'] ?? []
    expect(widgets.map(widget => [widget.id, widget.permission])).toEqual([
      ['crew.status', 'crew:read'],
    ])
    // Sized for the four-column grid of `crew.home` and the hub.
    expect(widgets.map(widget => widget.size)).toEqual([{ cols: 2, minCols: 1, maxCols: 4 }])
    // Every component is a file of this module, found through the resolver.
    expect(widgets.every(widget => widget.component.startsWith('/abs/./runtime/app/'))).toBe(true)
  })
})
