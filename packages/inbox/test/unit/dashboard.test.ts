import { describe, expect, it, vi } from 'vitest'
import type { Nuxt } from '@nuxt/schema'
import { extendDashboard, getDashboardItems } from '@frigear-nu/dashboard/utils'
import { INBOX_DASHBOARD, inboxDashboardItems } from '../../src/runtime/dashboard'

// The items register on `crew.home` (`settings.dashboard`) through `extendDashboard`, without a Nuxt build: a stand-in
// `nuxt` collects them. By default the module adds the same items to the hub's dashboard (`extendHubDashboard`).
type Widget = { id: string, order?: number, permission?: string, component: string, size?: object, platforms?: string[] }
const createNuxt = () => ({ options: {}, callHook: vi.fn() }) as unknown as Nuxt & { options: { widgets?: { _extensions?: Record<string, Widget[]> } } }

describe('inbox dashboard items', () => {
  it('registers inbox.unassigned and inbox.mine on crew.home, for the web', () => {
    const nuxt = createNuxt()
    extendDashboard(nuxt, INBOX_DASHBOARD, inboxDashboardItems(path => `/abs/${path}`))
    expect(INBOX_DASHBOARD).toBe('crew.home')
    expect(getDashboardItems(nuxt)['crew.home']).toEqual([
      { id: 'inbox.unassigned', title: 'Unassigned messages', titleKey: 'inbox.dashboard.unassigned', icon: 'i-lucide-inbox', platforms: ['web'], optional: true },
      { id: 'inbox.mine', title: 'Assigned to me', titleKey: 'inbox.dashboard.mine', icon: 'i-lucide-user-check', platforms: ['web'], optional: true },
    ])
    const widgets = nuxt.options.widgets?._extensions?.['dashboard.crew.home'] ?? []
    // Two stat cards side by side, after the other personal items.
    expect(widgets.map(widget => [widget.id, widget.order, widget.permission, widget.size])).toEqual([
      ['inbox.unassigned', 80, 'inbox:read', { cols: 2, minCols: 1, maxCols: 4 }],
      ['inbox.mine', 81, 'inbox:read', { cols: 2, minCols: 1, maxCols: 4 }],
    ])
    // Every component is a file of this module, found through the resolver.
    expect(widgets.every(widget => widget.component.startsWith('/abs/./runtime/app/'))).toBe(true)
  })
})
