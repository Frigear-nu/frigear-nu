/** The surface every card shares (`SectionCard`, `TableCard`, `StatCard`, `ListCard`). */
export const surfaceClass = 'bg-elevated/50 ring ring-default rounded-lg overflow-hidden'

export interface TableUi {
  root?: string
  th?: string
  td?: string
  tr?: string
  [slot: string]: string | undefined
}

export interface TableUiOptions {
  /**
   * For a `UTable sticky`: the table scrolls inside its card (`max-h-[70vh]`) so the header stays in view. Nuxt UI
   * gives the sticky header its own translucent background.
   */
  sticky?: boolean
}

/**
 * The `:ui` of a `UTable` inside a `TableCard`: small muted headers, compact rows on desktop and taller (touch
 * friendly) rows on mobile, clickable rows. `overrides` replace single slots (`tableUi({ tr: '' })` for rows that do
 * not open anything).
 */
export function tableUi(overrides: TableUi = {}, options: TableUiOptions = {}): TableUi {
  return {
    ...(options.sticky ? { root: 'max-h-[70vh]' } : {}),
    th: 'text-muted text-xs font-normal py-2',
    td: 'max-md:py-3 md:py-2',
    tr: 'cursor-pointer',
    ...overrides,
  }
}

/** The colours a tinted icon (`StatCard`, `ListCard`) or a trend can take: Nuxt UI's semantic colours. */
export type TintColor = 'primary' | 'secondary' | 'success' | 'info' | 'warning' | 'error' | 'neutral'

// Whole class names, so Tailwind sees them.
const TINTS: Record<TintColor, string> = {
  primary: 'bg-primary/10 ring-primary/25 text-primary',
  secondary: 'bg-secondary/10 ring-secondary/25 text-secondary',
  success: 'bg-success/10 ring-success/25 text-success',
  info: 'bg-info/10 ring-info/25 text-info',
  warning: 'bg-warning/10 ring-warning/25 text-warning',
  error: 'bg-error/10 ring-error/25 text-error',
  neutral: 'bg-elevated ring-default text-muted',
}

/**
 * The background, ring and text colour of a tinted icon in `color` (primary by default): put it on a rounded
 * `ring ring-inset` element around the icon, as `StatCard` does.
 */
export function iconTintClass(color: TintColor | undefined = 'primary'): string {
  return TINTS[color] ?? TINTS.primary
}
