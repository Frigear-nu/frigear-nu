// Framework-free grid packing of a dashboard: where each shown item goes in a grid of 2 or 4 columns, from the items'
// size hints (`WidgetDefinition.size`) and the user's sizes (`DashboardLayout.sizes`). Pure, so it gives the same
// result on the server and the client, and for every screen with the same number of columns.
import type { DashboardItemSizeOverride } from '../../types'

/** The most columns (of the four-column grid) or rows an item takes. */
export const DASHBOARD_MAX_SIZE = 4

/** An item's size as the packer reads it: widths in columns of the four-column grid, height in rows. */
export interface DashboardItemSize {
  /** Preferred width. */
  cols: number
  /** The narrowest it may shrink to, to fit the rest of a row. */
  minCols: number
  /** The widest it may grow to, to fill a row. */
  maxCols: number
  /** Height in rows. */
  rows: number
  /** The user chose the width: the packer never shrinks or grows it (it is still clamped to the grid). */
  fixed: boolean
  /** The user chose the height: the item stays in its row even beside shorter items (see `packDashboard`). */
  fixedRows: boolean
}

export interface PackItem extends Partial<DashboardItemSize> {
  id: string
  cols: number
  /** A collapsed item stays as tall as its title: it never grows down into the room beside a taller item. */
  collapsed?: boolean
}

/** Where an item goes: 1-based column and row lines, width in columns and height in rows. */
export interface PackPlacement {
  col: number
  row: number
  w: number
  h: number
}

const clamp = (value: number | undefined, min: number, max: number, fallback: number) => {
  const number = typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback
  return Math.min(max, Math.max(min, number))
}

/**
 * An item's effective size: its hint (`size`, else the deprecated `span`) with the defaults filled in (`cols` = `span`
 * or 1, `minCols` = `cols`, `maxCols` = `cols`, `rows` = 1, so an item changes width only within bounds it declares), and the user's size (`custom`) on top, kept within the item's
 * `minCols`..`maxCols`. A custom width makes the size `fixed`.
 */
export function resolveItemSize(
  item: { size?: { cols?: number, minCols?: number, maxCols?: number, rows?: number }, span?: number },
  custom?: DashboardItemSizeOverride | null,
): DashboardItemSize {
  const max = DASHBOARD_MAX_SIZE
  const preferred = clamp(item.size?.cols ?? item.span, 1, max, 1)
  const minCols = clamp(item.size?.minCols, 1, preferred, preferred)
  const maxCols = clamp(item.size?.maxCols, preferred, max, preferred)
  const fixed = typeof custom?.cols === 'number'
  return {
    cols: fixed ? clamp(custom!.cols, minCols, maxCols, preferred) : preferred,
    minCols,
    maxCols,
    rows: clamp(custom?.rows ?? item.size?.rows, 1, max, 1),
    fixed,
    fixedRows: typeof custom?.rows === 'number',
  }
}

/**
 * Places `items` (the shown ones, in the user's order) in a grid of `columns` columns:
 *
 * - Every size is clamped to its `minCols`..`maxCols` and to `1..columns`.
 * - A cursor walks the grid forward only, so the reading order always follows the user's order. Each item goes to the
 *   first spot at or after the cursor where it fits: at its preferred width, or narrower down to `minCols` when that is
 *   the room left (to the end of the row, or up to a taller item). Otherwise it moves on, to the next row.
 * - An item taller than one that starts in the cursor's row starts a row of its own: a short item (a stat) never sits
 *   beside a taller one (a list) that would stretch it or leave a hole under it. A shorter item may still sit beside a
 *   taller one that came first, stacked in the rows it spans. An item the user made taller (`fixedRows`) stays where it
 *   is, so resizing never makes it jump to another row.
 * - Once every item is placed, each row is filled. A row of items of one height that nothing else reaches into shares
 *   its free columns out evenly, one at a time in order, up to each item's `maxCols` (two stats that may grow fill a
 *   row half and half). In any other row the items, in order, grow toward `maxCols` into the free cells to their right
 *   that no other item takes, over every row they span.
 * - Last, an item beside a taller one grows down into the free cells under it, to the bottom of the taller one, so no
 *   row ends in a hole. A `collapsed` item does not.
 * - A `fixed` (user-sized) item never shrinks or grows sideways.
 *
 * With one column every item is one column wide, in order.
 */
export function packDashboard(items: readonly PackItem[], columns: number): Record<string, PackPlacement> {
  const width = Math.max(1, Math.trunc(columns))
  const grid: (string | undefined)[][] = []
  const cell = (row: number, col: number) => grid[row]?.[col]
  const free = (row: number, col: number, h: number) => {
    if (col < 0 || col >= width) return false
    for (let r = row; r < row + h; r++) if (cell(r, col) !== undefined) return false
    return true
  }
  const fill = (id: string | undefined, row: number, col: number, w: number, h: number) => {
    for (let r = row; r < row + h; r++) {
      grid[r] ??= []
      for (let c = col; c < col + w; c++) grid[r]![c] = id
    }
  }

  type Placed = { id: string, row: number, col: number, w: number, h: number, maxW: number, collapsed: boolean }
  const placed: Placed[] = []
  let cursorRow = 0
  let cursorCol = 0

  for (const item of items) {
    const cols = clamp(item.cols, 1, width, 1)
    const h = clamp(item.rows, 1, DASHBOARD_MAX_SIZE, 1)
    const minW = item.fixed ? cols : Math.min(cols, clamp(item.minCols, 1, width, 1))
    const maxW = item.fixed ? cols : Math.max(cols, clamp(item.maxCols, 1, width, cols))

    // Taller than an item that starts in the cursor's row: a row of its own.
    if (!item.fixedRows && cursorCol > 0 && placed.some(entry => entry.row === cursorRow && entry.h < h)) {
      cursorRow++
      cursorCol = 0
    }

    let spot: { row: number, col: number, w: number } | undefined
    for (let row = cursorRow; !spot; row++) {
      for (let col = row === cursorRow ? cursorCol : 0; col < width; col++) {
        if (!free(row, col, h)) continue
        let room = 0
        while (room < cols && free(row, col + room, h)) room++
        if (room >= minW) {
          spot = { row, col, w: room }
          break
        }
        // Too narrow here: skip past the taken cell that ends this run.
        col += room
      }
    }

    fill(item.id, spot.row, spot.col, spot.w, h)
    placed.push({ id: item.id, row: spot.row, col: spot.col, w: spot.w, h, maxW, collapsed: !!item.collapsed })
    cursorRow = spot.row
    cursorCol = spot.col + spot.w
    if (cursorCol >= width) {
      cursorRow++
      cursorCol = 0
    }
  }

  // Fill each row.
  const rows = [...new Set(placed.map(entry => entry.row))].sort((a, b) => a - b)
  for (const row of rows) {
    const inRow = placed.filter(candidate => candidate.row === row).sort((a, b) => a.col - b.col)
    const h = inRow[0]!.h
    const own = new Set(inRow.map(entry => entry.id))
    // A row of its own: one height, and every cell of its rows is free or one of its items.
    const alone = inRow.every(entry => entry.h === h)
      && Array.from({ length: h }, (_, r) => row + r).every(r => Array.from({ length: width }, (_, c) => cell(r, c)).every(id => id === undefined || own.has(id)))
    if (alone) {
      // Share the free columns out evenly, then lay the items out again from the left, in order.
      let spare = width - inRow.reduce((sum, entry) => sum + entry.w, 0)
      while (spare > 0 && inRow.some(entry => entry.w < entry.maxW)) {
        for (const entry of inRow) {
          if (spare > 0 && entry.w < entry.maxW) {
            entry.w++
            spare--
          }
        }
      }
      fill(undefined, row, 0, width, h)
      let col = 0
      for (const entry of inRow) {
        entry.col = col
        fill(entry.id, row, col, entry.w, h)
        col += entry.w
      }
      continue
    }
    // Otherwise each item, in order, grows into the free cells to its right.
    for (const entry of inRow) {
      while (entry.w < entry.maxW && free(entry.row, entry.col + entry.w, entry.h)) {
        fill(entry.id, entry.row, entry.col + entry.w, 1, entry.h)
        entry.w++
      }
    }
  }

  // Grow down beside a taller item, so no row ends in a hole.
  for (let changed = true; changed;) {
    changed = false
    for (const entry of placed) {
      if (entry.collapsed) continue
      const bottom = Math.max(...placed
        .filter(other => other.row < entry.row + entry.h && other.row + other.h > entry.row)
        .map(other => other.row + other.h))
      while (entry.row + entry.h < bottom && Array.from({ length: entry.w }, (_, c) => free(entry.row + entry.h, entry.col + c, 1)).every(Boolean)) {
        fill(entry.id, entry.row + entry.h, entry.col, entry.w, 1)
        entry.h++
        changed = true
      }
    }
  }

  return Object.fromEntries(placed.map(entry => [entry.id, { col: entry.col + 1, row: entry.row + 1, w: entry.w, h: entry.h }]))
}

/** The height of a grid row that holds at least one expanded item: it grows with its content from there. */
export const DASHBOARD_ROW_MIN = 'minmax(7rem,auto)'

/**
 * The `grid-template-rows` of a packing: a row is at least 7rem tall (`DASHBOARD_ROW_MIN`) when an item that is not
 * collapsed covers it, else `auto`, so a row of collapsed items stays as short as their titles. `'none'` for no rows.
 */
export function packRowTemplate(placements: Record<string, PackPlacement>, collapsed: (id: string) => boolean): string {
  const rows: boolean[] = []
  for (const [id, at] of Object.entries(placements)) {
    for (let row = at.row; row < at.row + at.h; row++) rows[row - 1] = rows[row - 1] || !collapsed(id)
  }
  return rows.length ? Array.from(rows, tall => tall ? DASHBOARD_ROW_MIN : 'auto').join(' ') : 'none'
}

/**
 * The stylesheet that places a dashboard's items: for each shown item the CSS variables of its place in the two- and
 * four-column grid (`--c2`/`--r2`/`--w2`/`--h2`, `--c4`/…), the row heights of the grid (`--rows2`, `--rows4`), and
 * `display: none` for the `hidden` items (nothing to show) and for the header link of the items in `hiddenLinks`.
 * `<Dashboard>` puts it in the page head rather than on each element, because on the server the head is rendered after
 * the body: by then every item has said whether it shows, so the server's HTML already has the final layout and the
 * page does not move when it hydrates.
 */
export function dashboardLayoutCss(
  name: string,
  placements: { 2: Record<string, PackPlacement>, 4: Record<string, PackPlacement> },
  rows: { 2: string, 4: string },
  hidden: readonly string[] = [],
  hiddenLinks: readonly string[] = [],
): string {
  const scope = `[data-dashboard=${JSON.stringify(name)}]`
  const rules = [`${scope} [data-dashboard-grid]{--rows2:${rows[2]};--rows4:${rows[4]}}`]
  const ids = new Set([...Object.keys(placements[2]), ...Object.keys(placements[4])])
  for (const id of ids) {
    const vars: string[] = []
    for (const columns of [2, 4] as const) {
      const at = placements[columns][id]
      if (at) vars.push(`--c${columns}:${at.col};--r${columns}:${at.row};--w${columns}:${at.w};--h${columns}:${at.h}`)
    }
    rules.push(`${scope} [data-dashboard-item=${JSON.stringify(id)}]{${vars.join(';')}}`)
  }
  for (const id of hidden) rules.push(`${scope} [data-dashboard-item=${JSON.stringify(id)}]{display:none}`)
  for (const id of hiddenLinks) rules.push(`${scope} [data-dashboard-item=${JSON.stringify(id)}] [data-dashboard-item-link]{display:none}`)
  return rules.join('\n')
}
