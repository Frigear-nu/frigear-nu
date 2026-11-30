declare global {
  /** Registered permissions, generated into the app's types by `@frigear-nu/auth` (`Permission`). Empty without it. */
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface FrigearPermissions {}
}

/** A registered permission once `@frigear-nu/auth` generated the app's types (`Permission`), else any string. */
export type WidgetPermission = [keyof FrigearPermissions] extends [never] ? string : Extract<keyof FrigearPermissions, string>

/** A size in columns (of a four-column grid) or rows. */
export type WidgetSizeUnit = 1 | 2 | 3 | 4

/** A widget's size hint: preferred, smallest and largest width in columns of a four-column grid, and its height in rows. */
export interface WidgetSize {
  /** Preferred width. Default: `span`, else 1. */
  cols?: WidgetSizeUnit
  /** The narrowest the widget may get to fit the rest of a row. Default `cols`: it does not shrink. */
  minCols?: WidgetSizeUnit
  /** The widest the widget may grow to fill a row. Default `cols`. */
  maxCols?: WidgetSizeUnit
  /** Height in grid rows. Default 1. */
  rows?: WidgetSizeUnit
}

/**
 * A widget: a Vue component a module contributes to a named area (e.g. `admin.dashboard`). The data is
 * presentation-free - the host decides how an area is laid out - and serializable, so the registry can be
 * generated at build time. Components are loaded lazily, only when their area is rendered.
 */
export type WidgetDefinition = {
  /** Stable identifier within an area; derived from the component file name when omitted. */
  id?: string
  /** Resolved path of the widget's Vue component (e.g. `resolver.resolve('./runtime/app/widgets/Foo.vue')`). */
  component: string
  /** Lower numbers render first. Widgets without an `order` render last, in registration order. */
  order?: number
  /**
   * How much room the widget would like in a grid of four columns. `<WidgetArea>` uses `cols`; a dashboard
   * (`@frigear-nu/dashboard`) also shrinks the widget toward `minCols` to fit a row, grows it toward `maxCols` to fill
   * one, and makes it `rows` rows tall. Defaults: `cols` = `span` or 1, `minCols` = `maxCols` = `cols`, `rows` = 1.
   */
  size?: WidgetSize
  /**
   * How many grid columns the widget spans in the default `<WidgetArea>` layout (1-4). Defaults to 1.
   * @deprecated Use `size.cols`; `span` is read only when `size.cols` is not set.
   */
  span?: 1 | 2 | 3 | 4
  /** Serializable props passed to the component. */
  props?: Record<string, unknown>
  /**
   * A free-form requirement (a role, an ability name, a feature flag...) that a `widgets:filter` listener can
   * act on to hide the widget. The widget module itself never interprets it.
   */
  requires?: string
  /**
   * The permission (`resource:action`) a viewer must hold to see the widget. Only hides it: a `widgets:filter` listener
   * (`@frigear-nu/authorization`) does the filtering, without one the widget is shown. The data behind it still checks.
   */
  permission?: WidgetPermission
  tags?: string[]
  meta?: Record<string, unknown>
}

/** A registered widget with its area and a guaranteed `id`. */
export type RegisteredWidget = WidgetDefinition & { id: string, area: string }

/** What `useWidgets` returns: everything but the component, which is resolved by `<WidgetArea>`. */
export type WidgetMeta = Omit<RegisteredWidget, 'component'>

export type ModuleOptions = Record<string, never>

/**
 * A tab: a Vue component a module contributes to a named area (e.g. `admin.users`) that the host renders with
 * `<WidgetTabs>`. Tabs live in their own registry, separate from widgets, with the same ordering and gating.
 */
export type TabDefinition = {
  /** Stable identifier within an area; derived from the component file name when omitted. Used as the `?tab=` value. */
  id?: string
  /** Resolved path of the tab's Vue component. */
  component: string
  /** Lower numbers render first. Tabs without an `order` render last, in registration order. */
  order?: number
  /** Serializable props passed to the component, next to the host's runtime `context`. */
  props?: Record<string, unknown>
  /** Plain label, used when `labelKey` is missing or can't be translated. Defaults to the id. */
  label?: string
  /** i18n key for the label, translated at render time when `@nuxtjs/i18n` is installed. */
  labelKey?: string
  /** Icon name shown next to the label (e.g. `i-lucide-credit-card`). */
  icon?: string
  /** A free-form requirement that a `tabs:filter` listener can act on; the widget module never interprets it. */
  requires?: string
  /** The permission a viewer must hold to see the tab; filtered by a `tabs:filter` listener, like `permission` of a widget. */
  permission?: WidgetPermission
  tags?: string[]
  meta?: Record<string, unknown>
}

/** A registered tab with its area and a guaranteed `id`. */
export type RegisteredTab = TabDefinition & { id: string, area: string }

/** What `useTabs` returns: everything but the component, with the label already translated. */
export type TabMeta = Omit<RegisteredTab, 'component' | 'labelKey' | 'label'> & { label: string, labelKey?: string }
