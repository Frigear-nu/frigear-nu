import type { CommandPaletteItem } from '@nuxt/ui'
import type { MenuItem } from '@frigear-nu/menu/utils'

// The shapes and constants of the admin ⌘K palette, shared by the build-time half (`./search`) and the runtime half
// (`defineAdminSearch`, `useAdminSearch`, `useAdminSearchGroups`). No Node or Nuxt Kit imports: the client loads it.

/** The menu the static palette entries (`extendAdminSearch`) live in: `admin.search.<group>`. */
export const ADMIN_SEARCH_MENU = 'admin.search'

/**
 * The palette's own groups, which every source can add to through `group`: the three sidebar groups and Actions.
 * Lower `order` comes first; a source without one gets `ADMIN_SEARCH_DEFAULT_ORDER`.
 */
export const ADMIN_SEARCH_GROUP_ORDER = { overview: 100, manage: 110, settings: 120, actions: 200 } as const
export const ADMIN_SEARCH_DEFAULT_ORDER = 300

/**
 * An entry of the palette: a Nuxt UI `CommandPaletteItem` (`label`, `icon`, `to`, `onSelect`, `suffix`, `avatar`, ...). A
 * `to` path gets the active locale's prefix.
 */
export type AdminSearchItem = CommandPaletteItem

/** What `items` and `search` of a source get. Paths in `to` need no locale prefix: the palette adds it. */
export type AdminSearchContext = {
  /** The message of `key` (a full key, `users.admin.search.group`) in the active locale, else `fallback`. */
  t: (key: string, fallback: string) => string
}

/** What `search` gets next to the query. */
export type AdminSearchQueryContext = AdminSearchContext & {
  /** Aborted when a newer query replaces this one (or the palette goes away); pass it on to `$fetch`. */
  signal: AbortSignal
}

/**
 * A source of the ⌘K palette, the argument of `defineAdminSearch` and `useAdminSearch`. It is either a group of its own
 * (`id`, with a `label` to head it, or none to show its items without a heading) or a few items added to an existing
 * group (`group`: `overview`, `manage`, `settings`, `actions` or another source's `id`).
 */
export type AdminSearchSource = {
  /** The group this source draws, unique across the palette. Needed unless `group` is set. */
  id?: string
  /** Adds the items to the group with this id instead of drawing a group of its own. */
  group?: string
  /** Heading of the group. None: the items show without one. Ignored with `group` (that group keeps its own). */
  label?: string
  /** i18n key of `label`. */
  labelKey?: string
  /** The permission (`resource:action`) the viewer needs to see the source at all (display only: the routes check too). */
  permission?: NonNullable<MenuItem['permission']>
  /** Place among the groups, lower first (sidebar groups 100-120, Actions 200, sources default 300). */
  order?: number
  /** Entries filtered by the palette as you type: a list, or a function read again whenever what it reads changes. */
  items?: AdminSearchItem[] | ((ctx: AdminSearchContext) => AdminSearchItem[])
  /**
   * Searches as you type (after a short pause, from `minLength` characters): the answer is shown as is, not filtered
   * again. A failed or refused (`401`/`403`) search shows nothing and does not break the palette. A source with `search`
   * always draws its own group, also with `group` (it is then headed like that group).
   */
  search?: (query: string, ctx: AdminSearchQueryContext) => AdminSearchItem[] | Promise<AdminSearchItem[]>
  /** Characters typed before `search` runs. Default 2. */
  minLength?: number
}

/**
 * The default export of a file passed to `registerAdminSearch`: one source, several, or a function returning them. The
 * function runs in the admin layout's `setup()`, so it may call composables (`useModuleT`, `useOverlay`, a module's
 * `use<Entity>Actions()`).
 */
export type AdminSearchDefinition = AdminSearchSource | AdminSearchSource[] | (() => AdminSearchSource | AdminSearchSource[])
