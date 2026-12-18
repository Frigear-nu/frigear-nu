import { describe, expect, it, vi } from 'vitest'
import { ADMIN_DASHBOARD_SIZES, toAdminDashboardItem } from '../../src/runtime/utils'

// Menu's and Widget's utils load their Vue runtimes, which a unit test has no use for.
vi.mock('@frigear-nu/menu/utils', () => ({ extendMenu: vi.fn() }))
vi.mock('@frigear-nu/widget/utils', () => ({ extendWidgets: vi.fn() }))

describe('toAdminDashboardItem', () => {
  it('gives a widget without a size the size of its position: stats one row tall, lists two', () => {
    expect(toAdminDashboardItem({ id: 'stat', component: 'Stat.vue' }, 'top').size).toEqual({ cols: 1, maxCols: 4, rows: 1 })
    expect(toAdminDashboardItem({ id: 'list', component: 'List.vue' }).size).toEqual(ADMIN_DASHBOARD_SIZES.main)
    expect(toAdminDashboardItem({ id: 'side', component: 'Side.vue' }, 'side').size).toEqual({ cols: 2, minCols: 1, maxCols: 4, rows: 2 })
  })

  it('keeps a widget\'s own size, with its position\'s height unless it sets rows', () => {
    expect(toAdminDashboardItem({ id: 'list', component: 'List.vue', size: { cols: 2, minCols: 1 } }, 'side').size)
      .toEqual({ cols: 2, minCols: 1, rows: 2 })
    expect(toAdminDashboardItem({ id: 'stat', component: 'Stat.vue', size: { cols: 1, maxCols: 4 } }, 'top').size)
      .toEqual({ cols: 1, maxCols: 4, rows: 1 })
    expect(toAdminDashboardItem({ id: 'tall', component: 'Tall.vue', size: { cols: 4, rows: 3 } }, 'side').size)
      .toEqual({ cols: 4, rows: 3 })
    // The deprecated `span` is left as it is.
    expect(toAdminDashboardItem({ id: 'old', component: 'Old.vue', span: 2 }).size).toBeUndefined()
  })

  it('marks a titled widget framed', () => {
    expect(toAdminDashboardItem({ id: 'list', component: 'List.vue', title: 'List', props: { a: 1 } }).props).toEqual({ a: 1, framed: true })
    expect(toAdminDashboardItem({ id: 'list', component: 'List.vue' }).props).toBeUndefined()
  })
})
