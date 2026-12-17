import type { Permission } from '@frigear-nu/auth/access'

export type ModuleOptions = {
  settings?: {
    /** Path prefix of the admin area. Defaults to `/admin`. */
    base?: string
    /**
     * The dashboard page at `base`. `true`/omitted = on, `false` = off (modules' own pages still get the layout),
     * or a custom path.
     */
    dashboard?: boolean | string
    /**
     * The permission (`resource:action`) needed to enter the admin area, applied as an access route rule on `<base>/**`
     * (only when `@frigear-nu/authorization` is installed) and carried by the "Admin" account-menu entry. Defaults to
     * `admin:access`, which this module registers and grants to the `admin` role. A custom permission must be registered
     * by the host. Pass `false` to set no rule and guard the area yourself. Replaces the removed `roles` setting.
     */
    permission?: Permission | false
    /**
     * Applies the `admin` layout to every page under `base` that has no layout of its own. An `admin` layout of the
     * app (`app/layouts/admin.vue`) or a layer replaces the module's and the area still renders in it. `false`
     * registers no layout and sets no layout rule. Defaults to `true`.
     */
    layout?: boolean
    /**
     * Target of the "Back to the site" link in the sidebar footer: a path (localised) or an absolute URL (another
     * host, opened as is). Defaults to the dashboard hub when `@frigear-nu/dashboard` has one ("Back to your
     * dashboard"), else `/`. `false` hides the link. Can be set per deploy with
     * `NUXT_PUBLIC_ADMIN_BACK_TO`.
     */
    backTo?: string | false
    /**
     * Text of the sidebar's back link, for any `backTo` target, the dashboard hub included. English by default; with
     * `@nuxtjs/i18n` the key `admin.backLabel` translates it per locale. Unset, the link reads "Back to your dashboard"
     * (hub) or "Back to the site". Can be set per deploy with `NUXT_PUBLIC_ADMIN_BACK_LABEL`.
     */
    backLabel?: string
  }
}

export type PublicModuleOptions = {
  base: string
  dashboard?: string
  backTo?: string | false
  /** `backTo` was not set: the layout links to the dashboard hub when there is one. */
  backToDefault?: boolean
  /** `settings.backLabel`: the back link's text, overriding the default labels. */
  backLabel?: string
  /**
   * The permission that guards the admin area (`settings.permission`), set only when `@frigear-nu/authorization`
   * enforces it. Unset, nothing guards the pages. Other modules check it before linking a user into the area.
   */
  permission?: string
}

/** How urgent an attention item is when its count is above zero: the colour of its row on the admin dashboard. */
export type AdminAttentionSeverity = 'error' | 'warning' | 'info'

/**
 * What an attention handler answers (`extendAdminAttention`): how many things wait, optionally with a link that beats
 * the registered `to` (a filtered list, one record), or `null` when the check does not apply to the caller (the item
 * is left out).
 */
export type AdminAttentionResult = number | { count: number, to?: string } | null

/** One item of `GET /api/admin/attention` (`adminApi.attention`). */
export type AdminAttentionItemDto = {
  id: string
  label: string
  /** i18n key of the label. */
  labelKey?: string
  icon?: string
  severity: AdminAttentionSeverity
  /** Things waiting; `0` reads as "all clear". */
  count: number
  /** Where the admin deals with them: a path (localised by the client) or an absolute URL. */
  to?: string
  /** The check failed: `count` is `0` and means nothing. */
  error?: boolean
}

/** The answer of `GET /api/admin/attention`: the checks the caller may see, in registration `order`. */
export type AdminAttentionDto = {
  items: AdminAttentionItemDto[]
}

/** The answer of `POST /api/admin/search/reindex` (`adminApi.search.reindex`). */
export type AdminSearchReindexDto = {
  /** One entry per registered search index, in registration order. */
  tables: Array<{
    table: string
    /** Rows read. */
    scanned: number
    /** Rows whose search columns differed and were rewritten. */
    updated: number
  }>
}
