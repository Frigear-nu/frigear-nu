import { describe, expect, it } from 'vitest'
import { dashboardLayoutCss, layoutDashboard, packDashboard, packRowTemplate, resolveItemSize, type PackItem } from '../../src/runtime/shared/pack'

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

  it('shares the free columns of a row of its own out evenly, in order', () => {
    expect(describePack([item('a', 3, { maxCols: 4 }), item('b', 2)], 4))
      .toEqual(['a@1,1:4x1', 'b@1,2:2x1'])
    // Both may grow: one column each, not all of it to the last.
    expect(describePack([item('a', 1, { maxCols: 2 }), item('b', 1, { maxCols: 4 })], 4))
      .toEqual(['a@1,1:2x1', 'b@3,1:2x1'])
    // `a` stops at its maxCols, `b` takes the rest.
    expect(describePack([item('a', 1, { maxCols: 2 }), item('b', 1, { maxCols: 4 }), item('c', 1)], 4))
      .toEqual(['a@1,1:2x1', 'b@3,1:1x1', 'c@4,1:1x1'])
  })

  it('grows an item only into cells no taller item takes', () => {
    // In row 2, `c` lands after the two-row `a` and grows into the cell after it.
    expect(describePack([item('a', 2, { rows: 2 }), item('b', 2), item('c', 1, { maxCols: 4 })], 4))
      .toEqual(['a@1,1:2x2', 'b@3,1:2x1', 'c@3,2:2x1'])
  })

  it('starts a row of its own for an item taller than one already in the row', () => {
    // A stat, then two lists: the stat keeps a compact row (and fills it), the lists share the next two.
    const stat = item('stat', 1, { maxCols: 4 })
    const list = (id: string) => item(id, 2, { minCols: 1, maxCols: 4, rows: 2 })
    expect(describePack([stat, list('signups'), list('links')], 4))
      .toEqual(['stat@1,1:4x1', 'signups@1,2:2x2', 'links@3,2:2x2'])
    // An item the user made taller stays in its row.
    expect(describePack([stat, { ...list('signups'), fixedRows: true }], 4))
      .toEqual(['stat@1,1:1x2', 'signups@2,1:3x2'])
    // The other way round, a shorter item still sits beside a taller one that came first.
    expect(describePack([list('signups'), stat], 4))
      .toEqual(['signups@1,1:2x2', 'stat@3,1:2x2'])
  })

  it('grows an item down beside a taller one, so the rows end together', () => {
    expect(describePack([item('tall', 2, { rows: 2 }), item('a', 2)], 4))
      .toEqual(['tall@1,1:2x2', 'a@3,1:2x2'])
    expect(describePack([item('a', 1, { maxCols: 4 }), item('tall', 1, { rows: 2 }), item('b', 1, { maxCols: 4 })], 4))
      .toEqual(['a@1,1:4x1', 'tall@1,2:1x2', 'b@2,2:3x2'])
    // A collapsed item stays as tall as its title.
    expect(describePack([item('tall', 2, { rows: 2 }), item('a', 2, { collapsed: true })], 4))
      .toEqual(['tall@1,1:2x2', 'a@3,1:2x1'])
  })

  it('never shrinks or grows a fixed (user-sized) item', () => {
    expect(describePack([item('a', 3), item('b', 2, { minCols: 1, maxCols: 4, fixed: true })], 4))
      .toEqual(['a@1,1:3x1', 'b@1,2:2x1'])
    expect(describePack([item('a', 2, { maxCols: 4, fixed: true })], 4)).toEqual(['a@1,1:2x1'])
  })

  it('fills a four-column row with three stats that may grow to two columns', () => {
    // The admin dashboard's stat row: the first stat takes the free column.
    const stat = (id: string) => item(id, 1, { maxCols: 2 })
    expect(describePack([stat('a'), stat('b'), stat('c')], 4))
      .toEqual(['a@1,1:2x1', 'b@3,1:1x1', 'c@4,1:1x1'])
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
    expect(resolveItemSize({})).toEqual({ cols: 1, minCols: 1, maxCols: 1, rows: 1, fixed: false, fixedRows: false })
    // An item changes width only within bounds it declares: `span: 2` stays two wide.
    expect(resolveItemSize({ span: 2 })).toEqual({ cols: 2, minCols: 2, maxCols: 2, rows: 1, fixed: false, fixedRows: false })
    expect(resolveItemSize({ span: 2, size: { cols: 3, maxCols: 4, rows: 2 } })).toEqual({ cols: 3, minCols: 3, maxCols: 4, rows: 2, fixed: false, fixedRows: false })
    expect(resolveItemSize({ size: { cols: 2, minCols: 1 } })).toEqual({ cols: 2, minCols: 1, maxCols: 2, rows: 1, fixed: false, fixedRows: false })
  })

  it('keeps minCols <= cols <= maxCols', () => {
    expect(resolveItemSize({ size: { cols: 2, minCols: 3, maxCols: 1 } })).toEqual({ cols: 2, minCols: 2, maxCols: 2, rows: 1, fixed: false, fixedRows: false })
  })

  it('takes the user\'s size within the item\'s bounds, fixing the width or height only when the user chose it', () => {
    const hint = { size: { cols: 2 as const, minCols: 1 as const, maxCols: 3 as const } }
    expect(resolveItemSize(hint, { cols: 4, rows: 3 })).toMatchObject({ cols: 3, rows: 3, fixed: true, fixedRows: true })
    expect(resolveItemSize(hint, { cols: 1 })).toMatchObject({ cols: 1, rows: 1, fixed: true, fixedRows: false })
    expect(resolveItemSize(hint, { rows: 2 })).toMatchObject({ cols: 2, rows: 2, fixed: false, fixedRows: true })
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

describe('the admin dashboard', () => {
  // The size hints of the items the modules add to the dashboard `admin` (`extendAdminDashboard`), in their order: stats
  // are one row tall and may grow to half the row, lists two rows tall (their position's height). Whatever a viewer may not see
  // drops out: the stats keep a row of their own and the lists pair up, with no holes.
  const stat = { cols: 1, maxCols: 2, rows: 1 }
  const list = { cols: 2, minCols: 1, maxCols: 4, rows: 2 }
  const admin: Array<[string, { cols: number, minCols?: number, maxCols?: number, rows?: number }]> = [
    ['users-new-users-stat', stat],
    ['events-upcoming-stat', stat],
    ['payments-revenue-stat', stat],
    ['forms-submissions-stat', stat],
    ['admin-attention', list],
    ['users-new-users', list],
    ['events-upcoming', { cols: 2, minCols: 1, rows: 2 }],
    ['payments-recent', { cols: 2, minCols: 1, rows: 2 }],
    ['audit-log-recent', list],
    ['admin-quick-links', list],
  ]
  // At two columns the sizes are halved, rounding up, as `<Dashboard>` does.
  const half = (cols: number) => Math.ceil(cols / 2)
  const packAdmin = (only: string[] | null, columns = 4) => describePack(admin
    .filter(([id]) => !only || only.includes(id))
    .map(([id, size]) => ({ id, ...resolveItemSize({ size: size as never }) }))
    .map(entry => columns === 2 ? { ...entry, cols: half(entry.cols), minCols: half(entry.minCols), maxCols: half(entry.maxCols) } : entry), columns)

  it('gives the stats a row of their own above the lists, at four columns', () => {
    expect(packAdmin(null)).toEqual([
      'users-new-users-stat@1,1:1x1', 'events-upcoming-stat@2,1:1x1', 'payments-revenue-stat@3,1:1x1', 'forms-submissions-stat@4,1:1x1',
      'admin-attention@1,2:2x2', 'users-new-users@3,2:2x2',
      'events-upcoming@1,4:2x2', 'payments-recent@3,4:2x2',
      'audit-log-recent@1,6:2x2', 'admin-quick-links@3,6:2x2',
    ])
  })

  it('fills the rows of an app with only the users module', () => {
    expect(packAdmin(['users-new-users-stat', 'users-new-users', 'admin-quick-links'])).toEqual([
      'users-new-users-stat@1,1:2x1',
      'users-new-users@1,2:2x2', 'admin-quick-links@3,2:2x2',
    ])
    expect(packAdmin(['users-new-users-stat', 'users-new-users', 'admin-quick-links'], 2)).toEqual([
      'users-new-users-stat@1,1:1x1',
      'users-new-users@1,2:1x2', 'admin-quick-links@2,2:1x2',
    ])
  })

  it('shares the stat row between two stats, and keeps a stat away from a list of the same viewer', () => {
    expect(packAdmin(['users-new-users-stat', 'events-upcoming-stat', 'events-upcoming', 'admin-quick-links'])).toEqual([
      'users-new-users-stat@1,1:2x1', 'events-upcoming-stat@3,1:2x1',
      'events-upcoming@1,2:2x2', 'admin-quick-links@3,2:2x2',
    ])
    // Staff who may only manage events: one stat over half the row, the list under it.
    expect(packAdmin(['events-upcoming-stat', 'events-upcoming'])).toEqual([
      'events-upcoming-stat@1,1:2x1',
      'events-upcoming@1,2:2x2',
    ])
  })

  it('shows the quick links across the whole row when nothing else is there', () => {
    expect(packAdmin(['admin-quick-links'])).toEqual(['admin-quick-links@1,1:4x2'])
  })
})

describe('layoutDashboard', () => {
  // The admin dashboard's sizes: stats one column (may grow to two) and one row, lists two columns and two rows.
  const stat = (id: string, extra: Partial<PackItem> = {}) => item(id, 1, { maxCols: 2, ...extra })
  const list = (id: string) => item(id, 2, { minCols: 1, maxCols: 4, rows: 2 })
  const stats = (count: number) => Array.from({ length: count }, (_, index) => stat(`s${index + 1}`))
  /** The placements at `columns` as `id@col,row:wxh`, in tracks. */
  const layout = (items: PackItem[], columns: 1 | 2 | 4) => {
    const placed = layoutDashboard(items)[columns]
    return items.map(({ id }) => {
      const at = placed[id]!
      return `${id}@${at.col},${at.row}:${at.w}x${at.h}`
    })
  }
  /** The widths of the stats, row by row: `[[4, 4, 4], [6, 6]]`. */
  const rows = (count: number, columns: 1 | 2 | 4) => {
    const placed = layoutDashboard([...stats(count), list('signups'), list('links')])[columns]
    const out: number[][] = []
    for (const { id } of stats(count)) (out[placed[id]!.row - 1] ??= []).push(placed[id]!.w)
    return out
  }

  it('shares a four-column row of 1 to 4 stats out evenly (twelve tracks), up to half the row for one', () => {
    expect(rows(1, 4)).toEqual([[6]])
    expect(rows(2, 4)).toEqual([[6, 6]])
    expect(rows(3, 4)).toEqual([[4, 4, 4]])
    expect(rows(4, 4)).toEqual([[3, 3, 3, 3]])
  })

  it('balances more stats over rows, never leaving one stat alone and wider than the rest', () => {
    expect(rows(5, 4)).toEqual([[4, 4, 4], [6, 6]])
    expect(rows(6, 4)).toEqual([[4, 4, 4], [4, 4, 4]])
    expect(rows(7, 4)).toEqual([[3, 3, 3, 3], [4, 4, 4]])
    expect(rows(8, 4)).toEqual([[3, 3, 3, 3], [3, 3, 3, 3]])
  })

  it('puts up to three stats in a row on two columns (six tracks)', () => {
    expect(rows(1, 2)).toEqual([[3]])
    expect(rows(2, 2)).toEqual([[3, 3]])
    expect(rows(3, 2)).toEqual([[2, 2, 2]])
    expect(rows(4, 2)).toEqual([[3, 3], [3, 3]])
    expect(rows(5, 2)).toEqual([[2, 2, 2], [3, 3]])
    expect(rows(6, 2)).toEqual([[2, 2, 2], [2, 2, 2]])
  })

  it('pairs stats up on one column, the last of an odd run across the row', () => {
    expect(rows(1, 1)).toEqual([[2]])
    expect(rows(2, 1)).toEqual([[1, 1]])
    expect(rows(3, 1)).toEqual([[1, 1], [2]])
    expect(rows(5, 1)).toEqual([[1, 1], [1, 1], [2]])
    expect(rows(6, 1)).toEqual([[1, 1], [1, 1], [1, 1]])
  })

  it('moves the lists up under the stats, in tracks', () => {
    expect(layout([...stats(5), list('signups'), list('links')], 4)).toEqual([
      's1@1,1:4x1', 's2@5,1:4x1', 's3@9,1:4x1',
      's4@1,2:6x1', 's5@7,2:6x1',
      'signups@1,3:6x2', 'links@7,3:6x2',
    ])
    // On two columns the packing gave the five stats three rows; the band needs two.
    expect(layout([...stats(5), list('signups'), list('links')], 2)).toEqual([
      's1@1,1:2x1', 's2@3,1:2x1', 's3@5,1:2x1',
      's4@1,2:3x1', 's5@4,2:3x1',
      'signups@1,3:3x2', 'links@4,3:3x2',
    ])
    expect(layout([...stats(3), list('signups')], 1)).toEqual([
      's1@1,1:1x1', 's2@2,1:1x1', 's3@1,2:2x1', 'signups@1,3:2x1',
    ])
  })

  it('leaves stats the user sized, and stats beside a taller item, to the packing', () => {
    expect(layout([stat('a', { cols: 2, fixed: true }), stat('b'), stat('c')], 4))
      .toEqual(['a@1,1:6x1', 'b@7,1:3x1', 'c@10,1:3x1'])
    expect(layout([list('signups'), stat('a')], 4)).toEqual(['signups@1,1:6x2', 'a@7,1:6x2'])
  })

  it('lays out stats again wherever they are in the order, each run of rows on its own', () => {
    const wide = item('wide', 4, { rows: 2 })
    expect(layout([...stats(2), wide, stat('s3'), stat('s4'), stat('s5')], 4)).toEqual([
      's1@1,1:6x1', 's2@7,1:6x1',
      'wide@1,2:12x2',
      's3@1,4:4x1', 's4@5,4:4x1', 's5@9,4:4x1',
    ])
  })

  it('places nothing for no items', () => {
    expect(layoutDashboard([])).toEqual({ 1: {}, 2: {}, 4: {} })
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

  it('sets the width on one column when it is given', () => {
    const css = dashboardLayoutCss('home', { 1: { a: { col: 1, row: 1, w: 1, h: 1 } }, 2: { a: placements[2].a }, 4: { a: placements[4].a } }, { 2: 'auto', 4: 'auto' })
    expect(css).toContain('[data-dashboard-item="a"]{--w1:1;--c2:1;--r2:1;--w2:1;--h2:1;--c4:1;--r4:1;--w4:2;--h4:1}')
  })

  it('quotes names and ids, so they cannot end the selector', () => {
    expect(dashboardLayoutCss('a"]{x}', { 2: {}, 4: {} }, { 2: 'none', 4: 'none' })).toContain('[data-dashboard="a\\"]{x}"]')
  })
})
