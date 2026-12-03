import type { WidgetDefinition } from '@frigear-nu/widget/utils'

/** Where the app runs: `mobile` inside the Capacitor shell of `@frigear-nu/mobile`, `web` everywhere else. */
export type DashboardPlatform = 'web' | 'mobile'

/** A serialisable condition: every key that is set must hold. */
export interface DashboardItemCondition {
  /** The item ships only when this Nuxt module is installed (decided at build time). */
  module?: string
  /** The item shows only on this platform. */
  platform?: DashboardPlatform
}

/**
 * An item of a named dashboard: a widget (`@frigear-nu/widget`) plus a title and where it shows. Everything except
 * `component` must be serialisable, it is written into the build.
 */
export type DashboardItem = WidgetDefinition & {
  /** Plain fallback title. */
  title?: string
  /** i18n key of the title, translated at render time when `@nuxtjs/i18n` has it. */
  titleKey?: string
  /** A Nuxt UI icon shown before the title in the item's frame (`i-lucide-ticket`). */
  icon?: string
  /** The platforms the item shows on. Default: both. */
  platforms?: DashboardPlatform[]
  /**
   * The item often has nothing for this viewer (no apps, no mailbox): it shows no title or skeleton while it loads, and
   * joins the grid only once it renders content, so it never appears just to vanish again.
   */
  optional?: boolean
  when?: DashboardItemCondition
}

/** What `#dashboard/registry` keeps of an item, next to the widget registry. */
export interface DashboardRegistryEntry {
  id: string
  title?: string
  titleKey?: string
  icon?: string
  platforms?: DashboardPlatform[]
  optional?: boolean
  when?: DashboardItemCondition
}

/**
 * The link an item puts in its frame's header, next to the title (`useDashboardItem().link`): where the whole list
 * behind the item lives. `to` is a path the item has already localised (its module's links helper does).
 */
export interface DashboardItemLink {
  to: string
  /** The link's text, naming what it opens ("All tickets"). Default "View all". */
  label?: string
}

/**
 * A user's size of one item, set in edit mode: the width in columns of the four-column grid (kept within the item's
 * `minCols`..`maxCols`, and narrowed to two columns on a two-column grid) and the height in rows. Each 1-4.
 */
export interface DashboardItemSizeOverride {
  cols?: number
  rows?: number
}

/** One user's layout of one dashboard. Ids that no longer exist are ignored. */
export interface DashboardLayout {
  /** Item ids in the user's order. Items missing from it keep their registered place. */
  order: string[]
  hidden: string[]
  collapsed: string[]
  /** Per-item settings, by item id (`useDashboardItem().settings`). */
  settings?: Record<string, Record<string, unknown>>
  /** The sizes the user chose, by item id. An item without one takes its size hint (`size`). */
  sizes?: Record<string, DashboardItemSizeOverride>
}

/** What `GET` and `PATCH /api/dashboard/me/layouts` answer: the caller's layouts by dashboard name. */
export interface DashboardLayoutsDto {
  layouts: Record<string, DashboardLayout>
}

/** The Home tab of `@frigear-nu/mobile`. */
export interface DashboardHomeTabOptions {
  /** The dashboard the tab renders. Default `crew.home`. */
  dashboard?: string
  /** The page path of the tab. Default `/crew`. */
  path?: string
  /** Tab label. Default `Home` (translated through `dashboard.home.label`). */
  label?: string
  /** Nuxt UI icon of the web tab bar. Default `i-lucide-house`. */
  icon?: string
  /**
   * Only these items of the dashboard, by id and in this order, e.g. `['shifts.next']` for a short "what's next" Home
   * while the rest stays in another tab. Default: every item.
   */
  items?: string[]
}

/** The pages of the signed-in hub. */
export interface DashboardPagesOptions {
  /**
   * The hub: a signed-in page with shortcuts to the areas of the `dashboard` menu and the `settings.home.dashboard`
   * dashboard, in the `dashboard` layout. A path, `true` for `/dashboard` (the default), or `false` to turn the area
   * off. Needs `@frigear-nu/auth`.
   */
  home?: string | boolean
}

export interface DashboardSettings {
  pages?: DashboardPagesOptions
  home?: {
    /** The dashboard the hub page renders below its shortcuts. Default `home`. */
    dashboard?: string
  }
}

export interface ModuleOptions {
  settings?: DashboardSettings
  /**
   * With `@frigear-nu/mobile`: a Home tab and a page at `path` rendering `<Dashboard :name>`. `false` turns it off.
   * Without mobile nothing is registered: a web app places `<Dashboard>` on a page itself.
   */
  homeTab?: DashboardHomeTabOptions | false
}

/** What the `dashboard:extend` hook tells its handlers, besides the `extend` function. */
export interface DashboardExtendContext {
  /** The dashboard the signed-in hub renders (`settings.home.dashboard`, `home` by default), unset without a hub. */
  hub?: string
}

export interface DashboardPublicConfig {
  /** The dashboard the Home tab page renders, `''` without one. */
  home: string
  /** The items the Home tab shows (`homeTab.items`), empty for every item. */
  homeItems: string[]
  pages: {
    /** The hub's path, unset when the area is off. */
    home?: string
  }
  /** The dashboard the hub page renders, `''` when the area is off. */
  homeDashboard: string
}
