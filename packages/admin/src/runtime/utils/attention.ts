import { isAbsolute, resolve } from 'node:path'
import type { Nuxt } from '@nuxt/schema'
import type { WidgetDefinition } from '@frigear-nu/widget/utils'
import type { AdminAttentionSeverity } from '../../types'

// The "Needs attention" registry, free of the menu and widget runtime so a unit test can load it.

/**
 * A check of the dashboard's "Needs attention" card (`extendAdminAttention`): something staff should act on, such as
 * applications to review or messages nobody has picked up.
 */
export type AdminAttentionItem = {
  /** Unique id, `<module>.<thing>` (`crew.applications`). A second registration under the same id replaces the first. */
  id: string
  /** Plain fallback label: what waits, as a short noun phrase ("Crew applications to review"). */
  label: string
  /** i18n key of the label. */
  labelKey?: string
  icon?: string
  /** How urgent the item is when its count is above zero. Default `warning`. */
  severity?: AdminAttentionSeverity
  /** Where the admin deals with it (a path, localised by the client). The handler may answer a more precise one. */
  to?: string
  /**
   * The permission the caller must hold to see the item (`resource:action`). Checked by `GET /api/admin/attention`
   * before the handler runs; the handler may check more itself (a `401`/`403` from it leaves the item out).
   */
  permission: NonNullable<WidgetDefinition['permission']>
  /**
   * Server file whose default export counts what waits: `(event: H3Event) => AdminAttentionResult` (a number, `{ count,
   * to }` or `null` to leave the item out). Absolute (`resolver.resolve(...)`) or relative to the app's `rootDir`.
   */
  handler: string
  /** Lower numbers come first. Default 100. */
  order?: number
}

declare module '@nuxt/schema' {
  interface NuxtOptions {
    /** Checks registered through `extendAdminAttention`, by id. */
    _adminAttention?: AdminAttentionItem[]
  }
}

/** The registered "Needs attention" checks, in `order`. */
export function getAdminAttention(nuxt: Nuxt): AdminAttentionItem[] {
  return [...nuxt.options._adminAttention ?? []].sort((a, b) => (a.order ?? 100) - (b.order ?? 100))
}

/**
 * Adds checks to the "Needs attention" card of the admin dashboard, one combined card for every module: each row is a
 * count with a link, `0` reads as "all clear". Call from a module's `setup()`. The card and its route
 * (`GET /api/admin/attention`) exist only once a module registered a check; each check is shown only to callers
 * holding its `permission`.
 *
 * ```ts
 * extendAdminAttention(nuxt, {
 *   id: 'crew.applications',
 *   label: 'Crew applications to review',
 *   labelKey: 'crew.admin.attention.applications',
 *   icon: 'i-lucide-user-check',
 *   permission: crewAccess.permissions.manage,
 *   handler: resolver.resolve('./runtime/server/attention/applications'),
 * })
 * ```
 */
export function extendAdminAttention(nuxt: Nuxt, items: AdminAttentionItem | AdminAttentionItem[]) {
  const list = nuxt.options._adminAttention ||= []
  for (const item of Array.isArray(items) ? items : [items]) {
    if (!item.id || !item.handler || !item.permission) {
      throw new Error(`[@frigear-nu/admin] extendAdminAttention: "${item.id}" needs an id, a handler and a permission.`)
    }
    const entry = { ...item, handler: isAbsolute(item.handler) ? item.handler : resolve(nuxt.options.rootDir, item.handler) }
    const existing = list.findIndex(other => other.id === item.id)
    if (existing === -1) list.push(entry)
    else list[existing] = entry
  }
}

/** Source of `#admin-attention`: the registered checks with their handlers, in `order`. */
export function adminAttentionTemplate(items: AdminAttentionItem[]): string {
  return [
    ...items.map((item, index) => `import handler${index} from ${JSON.stringify(item.handler)}`),
    `export const checks = [${items.map(({ handler: _handler, ...item }, index) => `\n  { ...${JSON.stringify(item)}, handler: handler${index} },`).join('')}\n]`,
    '',
  ].join('\n')
}
