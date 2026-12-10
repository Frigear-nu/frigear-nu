import { isAbsolute, resolve } from 'node:path'
import type { Nuxt } from '@nuxt/schema'
import { extendMenu } from '@frigear-nu/menu/utils'
import type { MenuItem } from '@frigear-nu/menu/utils'
import { ADMIN_SEARCH_MENU } from './search-shared'

// The ⌘K palette of the admin area, build-time half: what modules call in `setup()`. Free of app runtime imports, so a
// unit test can load it. The shapes live in `./search-shared`, which the client loads too.

export { ADMIN_SEARCH_DEFAULT_ORDER, ADMIN_SEARCH_GROUP_ORDER, ADMIN_SEARCH_MENU } from './search-shared'
export type { AdminSearchContext, AdminSearchDefinition, AdminSearchItem, AdminSearchQueryContext, AdminSearchSource } from './search-shared'

declare module '@nuxt/schema' {
  interface NuxtOptions {
    /** Files registered through `registerAdminSearch`, resolved, in registration order. */
    _adminSearch?: string[]
  }
}

/**
 * Adds static entries to the admin ⌘K palette, into `group` (default `actions`, headed "Actions"; also `overview`,
 * `manage`, `settings` or a source's `id`). Entries are menu items (`@frigear-nu/menu`): `labelKey`, `order` and
 * `permission` work as in the sidebar, and `method: 'post'` sends the request instead of navigating. Call from a
 * module's `setup()`. For entries with logic (`onSelect`, search as you type) use `registerAdminSearch`.
 *
 * ```ts
 * extendAdminSearch(nuxt, { label: 'Import events', icon: 'i-lucide-upload', to: adminRoute(nuxt, 'events', 'import') })
 * ```
 */
export const extendAdminSearch = (nuxt: Nuxt, items: MenuItem | MenuItem[], group = 'actions') =>
  extendMenu(nuxt, `${ADMIN_SEARCH_MENU}.${group}`, items)

/**
 * Registers a file whose default export is `defineAdminSearch(...)`: groups and entries of the admin ⌘K palette with
 * logic of their own (`onSelect`, search as you type, composables). Call from a module's `setup()` with a resolved path,
 * or a path relative to the app's `rootDir`. Registering the same file twice adds it once.
 *
 * ```ts
 * registerAdminSearch(nuxt, resolver.resolve('./runtime/app/admin-search'))
 * ```
 */
export function registerAdminSearch(nuxt: Nuxt, file: string) {
  const list = nuxt.options._adminSearch ||= []
  const path = isAbsolute(file) ? file : resolve(nuxt.options.rootDir, file)
  if (!list.includes(path)) list.push(path)
}

/** The files registered through `registerAdminSearch`, in registration order. */
export const getAdminSearch = (nuxt: Nuxt): string[] => [...nuxt.options._adminSearch ?? []]

/** Source of `#admin-search`: every registered file's default export, in registration order. */
export function adminSearchTemplate(files: string[]): string {
  return [
    ...files.map((file, index) => `import source${index} from ${JSON.stringify(file)}`),
    `export const sources = [${files.map((_, index) => `source${index}`).join(', ')}]`,
    '',
  ].join('\n')
}
