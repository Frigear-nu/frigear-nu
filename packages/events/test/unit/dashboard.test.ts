import { describe, expect, it, vi } from 'vitest'
import type { Nuxt } from '@nuxt/schema'
import { extendDashboard, getDashboardItems } from '@frigear-nu/dashboard/utils'
import { eventsHubDashboardItems } from '../../src/runtime/dashboard'

// The module adds these items to the hub's dashboard (`extendHubDashboard`, tested in @frigear-nu/dashboard); here they
// register on a dashboard through `extendDashboard`, without a Nuxt build: a stand-in `nuxt` collects them.
type Widget = { id: string, order?: number, permission?: string, component: string, size?: object }
const createNuxt = () => ({ options: {}, callHook: vi.fn() }) as unknown as Nuxt & { options: { widgets?: { _extensions?: Record<string, Widget[]> } } }

describe('events hub dashboard items', () => {
  it('registers "My next ticket" as an optional item with an icon', () => {
    const nuxt = createNuxt()
    extendDashboard(nuxt, 'home', eventsHubDashboardItems(path => `/abs/${path}`))
    expect(getDashboardItems(nuxt).home).toEqual([
      { id: 'events.next-ticket', title: 'My next ticket', titleKey: 'events.dashboard.nextTicket', icon: 'i-lucide-ticket', optional: true },
    ])
    const widgets = nuxt.options.widgets?._extensions?.['dashboard.home'] ?? []
    expect(widgets.map(widget => [widget.id, widget.permission, widget.size])).toEqual([
      ['events.next-ticket', 'tickets:read', { cols: 2, minCols: 1, maxCols: 4 }],
    ])
    expect(widgets[0]?.component).toBe('/abs/./runtime/app/dashboard/MyNextTicket.vue')
  })
})
