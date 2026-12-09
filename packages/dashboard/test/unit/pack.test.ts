import { describe, expect, it } from 'vitest'
import { dashboardLayoutCss, packDashboard, packRowTemplate, resolveItemSize, type PackItem } from '../../src/runtime/shared/pack'

/** An item of `cols` columns that keeps its width unless told otherwise. */
const item = (id: string, cols: number, extra: Partial<PackItem> = {}): PackItem => ({ id, cols, minCols: cols, maxCols: cols, rows: 1, ...extra })
/** The placements as `id@col,row:wxh`, in the given item order. */
const describePack = (items: PackItem[], columns: number) => {
  const packed = packDashboard(items, columns)
  return items.map(({ id }) => {
    const at = packed[id]!
    return `${id}@${at.col},${at.row}:${at.w}x${at.h}`
  })
}

describe('packDashboard', () => {
  it('places items in order, row by row', () => {
    expect(describePack([item('a', 1), item('b', 2), item('c', 1), item('d', 4)], 4))
      .toEqual(['a@1,1:1x1', 'b@2,1:2x1', 'c@4,1:1x1', 'd@1,2:4x1'])
  })

  it('shrinks an item toward its minCols to fit the room left in a row', () => {
    expect(describePack([item('a', 3), item('b', 2, { minCols: 1 })], 4))
      .toEqual(['a@1,1:3x1', 'b@4,1:1x1'])
  })

  it('moves an item too wide for the room left to the next row, and never back', () => {
    expect(describePack([item('a', 3), item('b', 2), item('c', 1)], 4))
      // `c` would fit in the gap after `a`, but goes after `b` so the order holds.
      .toEqual(['a@1,1:3x1', 'b@1,2:2x1', 'c@3,2:1x1'])
  })

  it('grows the items of a row toward maxCols to fill it, in order', () => {
    expect(describePack([item('a', 3, { maxCols: 4 }), item('b', 2)], 4))
      .toEqual(['a@1,1:4x1', 'b@1,2:2x1'])
    // `a` has `b` right beside it, so `b` takes the rest of the row.
    expect(describePack([item('a', 1, { maxCols: 2 }), item('b', 1, { maxCols: 4 })], 4))
      .toEqual(['a@1,1:1x1', 'b@2,1:3x1'])
  })

  it('grows an item only into cells no taller item takes', () => {
    // In row 2, `c` lands after the two-row `a` and grows into the cell after it.
    expect(describePack([item('a', 2, { rows: 2 }), item('b', 2), item('c', 1, { maxCols: 4 })], 4))
      .toEqual(['a@1,1:2x2', 'b@3,1:2x1', 'c@3,2:2x1'])
    // `a` cannot grow past `tall`; `b`, after it, takes the rest of the row.
    expect(describePack([item('a', 1, { maxCols: 4 }), item('tall', 1, { rows: 2 }), item('b', 1, { maxCols: 4 })], 4))
      .toEqual(['a@1,1:1x1', 'tall@2,1:1x2', 'b@3,1:2x1'])
  })

  it('sets a two-row item beside two one-row items', () => {
    expect(describePack([item('tall', 2, { rows: 2 }), item('a', 2), item('b', 2)], 4))
      .toEqual(['tall@1,1:2x2', 'a@3,1:2x1', 'b@3,2:2x1'])
  })

  it('never shrinks or grows a fixed (user-sized) item', () => {
    expect(describePack([item('a', 3), item('b', 2, { minCols: 1, maxCols: 4, fixed: true })], 4))
      .toEqual(['a@1,1:3x1', 'b@1,2:2x1'])
    expect(describePack([item('a', 2, { maxCols: 4, fixed: true })], 4)).toEqual(['a@1,1:2x1'])
  })

  it('fills a four-column row with three stats that may grow to two columns', () => {
    // The admin dashboard's stat row: the last stat takes the free column.
    const stat = (id: string) => item(id, 1, { maxCols: 2 })
    expect(describePack([stat('a'), stat('b'), stat('c')], 4))
      .toEqual(['a@1,1:1x1', 'b@2,1:1x1', 'c@3,1:2x1'])
  })

  it('clamps every size to the grid at 2 and 1 columns', () => {
    const items = [item('a', 4, { minCols: 1 }), item('b', 3, { minCols: 2 }), item('c', 1, { maxCols: 4 })]
    expect(describePack(items, 2)).toEqual(['a@1,1:2x1', 'b@1,2:2x1', 'c@1,3:2x1'])
    expect(describePack(items, 1)).toEqual(['a@1,1:1x1', 'b@1,2:1x1', 'c@1,3:1x1'])
    expect(describePack([item('fixed', 4, { fixed: true })], 2)).toEqual(['fixed@1,1:2x1'])
  })

  it('places nothing for no items', () => {
    expect(packDashboard([], 4)).toEqual({})
  })
})

describe('resolveItemSize', () => {
  it('fills in the defaults from size, else the deprecated span', () => {
    expect(resolveItemSize({})).toEqual({ cols: 1, minCols: 1, maxCols: 1, rows: 1, fixed: false })
    // An item changes width only within bounds it declares: `span: 2` stays two wide.
    expect(resolveItemSize({ span: 2 })).toEqual({ cols: 2, minCols: 2, maxCols: 2, rows: 1, fixed: false })
    expect(resolveItemSize({ span: 2, size: { cols: 3, maxCols: 4, rows: 2 } })).toEqual({ cols: 3, minCols: 3, maxCols: 4, rows: 2, fixed: false })
    expect(resolveItemSize({ size: { cols: 2, minCols: 1 } })).toEqual({ cols: 2, minCols: 1, maxCols: 2, rows: 1, fixed: false })
  })

  it('keeps minCols <= cols <= maxCols', () => {
    expect(resolveItemSize({ size: { cols: 2, minCols: 3, maxCols: 1 } })).toEqual({ cols: 2, minCols: 2, maxCols: 2, rows: 1, fixed: false })
  })

  it('takes the user\'s size within the item\'s bounds, fixing the width only when the user chose one', () => {
    const hint = { size: { cols: 2 as const, minCols: 1 as const, maxCols: 3 as const } }
    expect(resolveItemSize(hint, { cols: 4, rows: 3 })).toMatchObject({ cols: 3, rows: 3, fixed: true })
    expect(resolveItemSize(hint, { cols: 1 })).toMatchObject({ cols: 1, rows: 1, fixed: true })
    expect(resolveItemSize(hint, { rows: 2 })).toMatchObject({ cols: 2, rows: 2, fixed: false })
  })
})

describe('packRowTemplate', () => {
  const tall = 'minmax(7rem,auto)'

  it('gives a row with an expanded item a 7rem minimum, and a row of collapsed items its content height', () => {
    const packed = packDashboard([item('a', 2), item('b', 2), item('c', 2), item('d', 2), item('e', 4)], 4)
    const collapsed = new Set(['c', 'd', 'b'])
    expect(packRowTemplate(packed, id => collapsed.has(id))).toEqual(`${tall} auto ${tall}`)
  })

  it('counts every row an expanded item spans', () => {
    const packed = packDashboard([item('tall', 2, { rows: 2 }), item('a', 2), item('b', 2)], 4)
    expect(packRowTemplate(packed, id => id !== 'tall')).toEqual(`${tall} ${tall}`)
    expect(packRowTemplate(packed, () => true)).toEqual('auto auto')
  })

  it('is none without rows', () => {
    expect(packRowTemplate({}, () => false)).toBe('none')
  })
})

describe('the hub of an app with every personal item', () => {
  // The size hints of the items the volunteering modules and OAuth Server add to the hub, in their order (kept in step
  // with each module's `runtime/dashboard.ts`). Whatever a user does not have drops out: the rows still fill.
  const hub: Array<[string, { cols: number, minCols?: number, maxCols?: number }]> = [
    ['oauth-server.apps', { cols: 4, minCols: 2 }],
    ['crew.status', { cols: 2, minCols: 1 }],
    ['shifts.next', { cols: 2, minCols: 1 }],
    ['shifts.on-now', { cols: 2, minCols: 1 }],
    ['shifts.swaps', { cols: 1, maxCols: 2 }],
    ['operations.wristband', { cols: 1, maxCols: 2 }],
    ['operations.upcoming', { cols: 1, maxCols: 2 }],
    ['teams.mine', { cols: 2, minCols: 1 }],
    ['help-center.onboarding', { cols: 2, minCols: 1 }],
    ['inbox.unassigned', { cols: 2, minCols: 1 }],
    ['inbox.mine', { cols: 2, minCols: 1 }],
  ]
  const packHub = (without: string[] = []) => describePack(hub
    .filter(([id]) => !without.includes(id))
    .map(([id, size]) => ({ id, ...resolveItemSize({ size }) })), 4)

  it('fills every row at four columns with all of them', () => {
    expect(packHub()).toEqual([
      'oauth-server.apps@1,1:4x1',
      'crew.status@1,2:2x1', 'shifts.next@3,2:2x1',
      'shifts.on-now@1,3:2x1', 'shifts.swaps@3,3:1x1', 'operations.wristband@4,3:1x1',
      'operations.upcoming@1,4:1x1', 'teams.mine@2,4:2x1', 'help-center.onboarding@4,4:1x1',
      'inbox.unassigned@1,5:2x1', 'inbox.mine@3,5:2x1',
    ])
  })

  it('fills every row for a volunteer without apps, a wristband or a mailbox', () => {
    expect(packHub(['oauth-server.apps', 'operations.wristband', 'inbox.unassigned', 'inbox.mine'])).toEqual([
      'crew.status@1,1:2x1', 'shifts.next@3,1:2x1',
      'shifts.on-now@1,2:2x1', 'shifts.swaps@3,2:1x1', 'operations.upcoming@4,2:1x1',
      'teams.mine@1,3:2x1', 'help-center.onboarding@3,3:2x1',
    ])
  })

  it('fills every row for staff without a wristband', () => {
    expect(packHub(['operations.wristband'])).toEqual([
      'oauth-server.apps@1,1:4x1',
      'crew.status@1,2:2x1', 'shifts.next@3,2:2x1',
      'shifts.on-now@1,3:2x1', 'shifts.swaps@3,3:1x1', 'operations.upcoming@4,3:1x1',
      'teams.mine@1,4:2x1', 'help-center.onboarding@3,4:2x1',
      'inbox.unassigned@1,5:2x1', 'inbox.mine@3,5:2x1',
    ])
  })
})

describe('dashboardLayoutCss', () => {
  const placements = {
    2: { a: { col: 1, row: 1, w: 1, h: 1 }, b: { col: 2, row: 1, w: 1, h: 2 } },
    4: { a: { col: 1, row: 1, w: 2, h: 1 }, b: { col: 3, row: 1, w: 2, h: 2 } },
  }

  it('scopes every rule to the dashboard and places each shown item in both grids', () => {
    const css = dashboardLayoutCss('home', placements, { 2: 'auto', 4: 'minmax(7rem,auto)' })
    expect(css.split('\n')).toEqual([
      '[data-dashboard="home"] [data-dashboard-grid]{--rows2:auto;--rows4:minmax(7rem,auto)}',
      '[data-dashboard="home"] [data-dashboard-item="a"]{--c2:1;--r2:1;--w2:1;--h2:1;--c4:1;--r4:1;--w4:2;--h4:1}',
      '[data-dashboard="home"] [data-dashboard-item="b"]{--c2:2;--r2:1;--w2:1;--h2:2;--c4:3;--r4:1;--w4:2;--h4:2}',
    ])
  })

  it('hides the items with nothing to show and the header links that should not show', () => {
    const css = dashboardLayoutCss('home', placements, { 2: 'none', 4: 'none' }, ['crew.status'], ['events.next-ticket'])
    expect(css).toContain('[data-dashboard="home"] [data-dashboard-item="crew.status"]{display:none}')
    expect(css).toContain('[data-dashboard="home"] [data-dashboard-item="events.next-ticket"] [data-dashboard-item-link]{display:none}')
  })

  it('quotes names and ids, so they cannot end the selector', () => {
    expect(dashboardLayoutCss('a"]{x}', { 2: {}, 4: {} }, { 2: 'none', 4: 'none' })).toContain('[data-dashboard="a\\"]{x}"]')
  })
})
