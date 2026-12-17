import type { CommandPaletteGroup, NavigationMenuItem } from '@nuxt/ui'
import type { MaybeRefOrGetter, ShallowRef } from 'vue'
import type { MenuItem } from '@frigear-nu/menu/utils'
import { sources as registeredDefinitions } from '#admin-search'
import { ADMIN_SEARCH_DEFAULT_ORDER, ADMIN_SEARCH_GROUP_ORDER, ADMIN_SEARCH_MENU } from '../../utils/search-shared'
import type { AdminSearchContext, AdminSearchDefinition, AdminSearchItem, AdminSearchSource } from '../../utils/search-shared'
import { $fetch, computed, getCurrentScope, onScopeDispose, ref, reloadNuxtApp, shallowRef, toValue, useLocaleLink, useMenu, useModuleT, useNuxtApp, useState, watch } from '#imports'

/** A sidebar group as the palette shows it: `useAdminSearchGroups` lists its links first, one palette group each. */
export type AdminSearchNavGroup = {
  /** `overview`, `manage` or `settings`. */
  id: string
  label?: string
  links: NavigationMenuItem[]
}

const toSources = (definition: AdminSearchDefinition): AdminSearchSource[] => {
  const value = typeof definition === 'function' ? definition() : definition
  return Array.isArray(value) ? value : [value]
}

/** The sources added through `useAdminSearch`, per app (per request on the server). */
function scopedSources(): ShallowRef<AdminSearchSource[]> {
  const nuxtApp = useNuxtApp() as unknown as { _adminSearchScoped?: ShallowRef<AdminSearchSource[]> }
  return nuxtApp._adminSearchScoped ||= shallowRef([])
}

/**
 * Adds groups or entries to the admin ⌘K palette from a page, a component or a plugin, as long as it lives: a page's
 * own actions are gone once you leave it. Takes what `defineAdminSearch` takes; a function is called right away.
 *
 * ```ts
 * useAdminSearch({ id: 'event', label: 'This event', items: () => [
 *   { label: 'Publish event', icon: 'i-lucide-send', onSelect: () => actions.publish(event.value) },
 * ] })
 * ```
 */
export function useAdminSearch(definition: AdminSearchDefinition): void {
  const list = scopedSources()
  const added = toSources(definition)
  list.value = [...list.value, ...added]
  if (getCurrentScope()) {
    onScopeDispose(() => {
      list.value = list.value.filter(source => !added.includes(source))
    })
  }
}

type Draft = {
  id: string
  label?: string
  order: number
  items: AdminSearchItem[]
  /** Made for an entry or a source that named it before any source defined it: a defining source still sets its label. */
  implicit: boolean
  ignoreFilter?: boolean
}

const SEARCH_DELAY = 200
const isRefused = (error: unknown) => {
  const status = (error as { statusCode?: number, status?: number } | null)?.statusCode ?? (error as { status?: number } | null)?.status
  return status === 401 || status === 403
}

/**
 * The groups of the admin ⌘K palette: the sidebar's links (`nav`), the entries of `extendAdminSearch`, the files of
 * `registerAdminSearch` and the sources of `useAdminSearch`, merged by group id and sorted by `order`. Bind
 * `searchTerm` and `loading` to the palette (`AppShell`'s `v-model:search-term` and `search-loading`), so sources with
 * `search` see what is typed. The admin layout uses it; a layout of your own calls it the same way to keep every group.
 *
 * ```ts
 * const { groups, searchTerm, loading } = useAdminSearchGroups(navGroups)
 * ```
 */
export function useAdminSearchGroups(nav: MaybeRefOrGetter<AdminSearchNavGroup[]>) {
  const nuxtApp = useNuxtApp()
  const moduleT = useModuleT('admin')
  const { localize } = useLocaleLink()
  const i18n = (nuxtApp as unknown as { $i18n?: { t: (key: string) => string, te?: (key: string) => boolean } }).$i18n
  const t = (key: string, fallback: string) => i18n?.te?.(key) ? i18n.t(key) : fallback
  const context: AdminSearchContext = { t }

  // The registered files, set up once, here in the layout's `setup()`: a function may call composables.
  const fileSources = registeredDefinitions.flatMap(toSources)
  const scoped = scopedSources()
  const all = computed(() => [...fileSources, ...scoped.value])

  // Sources hidden by permission go through the menus' `menus:filter` (`@frigear-nu/authorization` listens), so Admin
  // needs no access layer of its own. Re-checked when the viewer's access changes (`access:version`).
  const accessVersion = useState<number>('access:version', () => 0)
  const visible = shallowRef<AdminSearchSource[]>(all.value.filter(source => !source.permission))
  watch([all, accessVersion], async ([list]) => {
    const ctx = { menu: 'admin', path: ADMIN_SEARCH_MENU, items: list.map((source, index) => ({ index, permission: source.permission })) }
    await (nuxtApp.hooks as unknown as { callHook: (name: 'menus:filter', ctx: unknown) => Promise<void> }).callHook('menus:filter', ctx)
    visible.value = ctx.items.map(({ index }) => list[index]!)
  }, { immediate: true })

  // The static entries (`extendAdminSearch`): menu items, already translated and filtered by `useMenu`.
  const { data: entries } = useMenu(`${ADMIN_SEARCH_MENU}.*`)

  const localizeItem = (item: AdminSearchItem): AdminSearchItem =>
    typeof item.to === 'string' && item.to.startsWith('/') && !item.external ? { ...item, to: localize(item.to) } : item
  const entryItem = (entry: MenuItem): AdminSearchItem => {
    const base: AdminSearchItem = { id: entry.id, label: entry.label, description: entry.description, icon: entry.icon }
    if (entry.method === 'post' && entry.to) {
      const to = entry.to
      // An action, like in the account menu: send the request, then reload the site's home page.
      return { ...base, onSelect: async () => {
        await $fetch(to, { method: 'POST' })
        await reloadNuxtApp({ path: localize('/') })
      } }
    }
    return localizeItem({ ...base, to: entry.to, external: entry.external })
  }
  const staticItems = (source: AdminSearchSource) =>
    (typeof source.items === 'function' ? source.items(context) : source.items ?? []).map(localizeItem)

  // What is typed, and the answers of the sources that search as you type.
  const searchTerm = ref('')
  const loading = ref(false)
  const results = shallowRef(new Map<AdminSearchSource, AdminSearchItem[]>())
  const query = computed(() => searchTerm.value.trim())
  const searching = (source: AdminSearchSource) => !!source.search && query.value.length >= (source.minLength ?? 2)
  let timer: ReturnType<typeof setTimeout> | undefined
  let controller: AbortController | undefined
  const cancel = () => {
    clearTimeout(timer)
    controller?.abort()
  }
  watch([query, visible], ([q, list]) => {
    cancel()
    const searchers = list.filter(searching)
    if (!searchers.length) {
      results.value = new Map()
      loading.value = false
      return
    }
    loading.value = true
    timer = setTimeout(async () => {
      const current = controller = new AbortController()
      const answers = await Promise.all(searchers.map(async (source): Promise<[AdminSearchSource, AdminSearchItem[]]> => {
        try {
          return [source, (await source.search!(q, { ...context, signal: current.signal })).map(localizeItem)]
        }
        catch (error) {
          if (!current.signal.aborted && !isRefused(error)) console.warn(`[@frigear-nu/admin] The ⌘K search "${source.id ?? source.group}" failed:`, error)
          return [source, []]
        }
      }))
      if (current.signal.aborted) return
      results.value = new Map(answers)
      loading.value = false
    }, SEARCH_DELAY)
  })
  if (getCurrentScope()) onScopeDispose(cancel)

  const builtInLabel = (id: string) => id === 'actions' ? moduleT('search.actions', 'Actions') : undefined
  const builtInOrder = (id: string) => (ADMIN_SEARCH_GROUP_ORDER as Record<string, number>)[id]

  const groups = computed<CommandPaletteGroup<AdminSearchItem>[]>(() => {
    const drafts = new Map<string, Draft>()
    const draft = (id: string): Draft => {
      let found = drafts.get(id)
      if (!found) {
        found = { id, label: builtInLabel(id), order: builtInOrder(id) ?? ADMIN_SEARCH_DEFAULT_ORDER, items: [], implicit: builtInOrder(id) === undefined }
        drafts.set(id, found)
      }
      return found
    }

    for (const group of toValue(nav)) {
      const target = draft(group.id)
      target.label = group.label
      target.implicit = false
      target.items.push(...group.links.map(({ label, icon, to }) => ({ id: String(to ?? label), label, icon, to })))
    }

    for (const entry of entries.value ?? []) {
      draft((entry.group ?? 'search').replace(/^search\.?/, '') || 'actions').items.push(entryItem(entry))
    }

    const sources = visible.value
    // Sources with an id define their group (label, order) before others add to it.
    for (const source of sources.filter(source => !source.group || source.search)) {
      const id = source.id ?? `${source.group}-search`
      const defined = drafts.has(id) && !drafts.get(id)!.implicit
      const target = draft(id)
      if (!defined) {
        // A searching source with `group` gets a group of its own, headed like that group and placed right after it.
        const parent = source.group ? drafts.get(source.group) : undefined
        target.label = source.labelKey
          ? t(source.labelKey, source.label ?? '')
          : source.label ?? (source.group ? parent?.label ?? builtInLabel(source.group) : undefined)
        target.order = source.order ?? (source.group ? (parent?.order ?? builtInOrder(source.group) ?? ADMIN_SEARCH_DEFAULT_ORDER) + 1 : ADMIN_SEARCH_DEFAULT_ORDER)
        target.implicit = false
      }
      const own = staticItems(source)
      if (searching(source)) {
        // The answer is shown as is; the source's own items stay only when they match what is typed.
        const needle = query.value.toLowerCase()
        target.ignoreFilter = true
        target.items.push(...(results.value.get(source) ?? []), ...own.filter(item => String(item.label ?? '').toLowerCase().includes(needle)))
      }
      else {
        target.items.push(...own)
      }
    }
    for (const source of sources.filter(source => source.group && !source.search)) {
      draft(source.group!).items.push(...staticItems(source))
    }

    return [...drafts.values()]
      .filter(group => group.items.length)
      .sort((a, b) => a.order - b.order)
      .map(({ id, label, items, ignoreFilter }) => ({ id: `admin-search-${id}`, label, items, ...(ignoreFilter ? { ignoreFilter } : {}) }))
  })

  return { groups, searchTerm, loading }
}
