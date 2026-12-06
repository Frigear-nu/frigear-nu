import { computed, inject, ref, shallowRef, type ComputedRef, type InjectionKey, type Ref, type ShallowRef } from 'vue'
import type { DashboardItemLink } from '../../../types'

/**
 * What an item tells its frame, as functions the frame calls when it renders (`bind`). Each one is optional; one that is
 * left out falls back to the matching ref of the context.
 */
export interface DashboardItemSources {
  /** Whether the item is still loading its data: the frame shows a skeleton. */
  loading?: () => boolean
  /** The error of the item's data, or `null`: the frame shows it with a retry button. */
  error?: () => unknown
  /** Whether the item has nothing to show this viewer: it leaves the grid (an `optional` item never shows then). */
  empty?: () => boolean
  /**
   * The link in the frame's header ("All tickets"). Known before the item's data is (the server renders it right after
   * the item starts); whether it shows is `showLink`.
   */
  link?: DashboardItemLink
  /** Whether the header shows `link`, such as only once there is a ticket. Default: always. */
  showLink?: () => boolean
}

export interface DashboardItemContext {
  /** The dashboard's name. */
  dashboard: string
  /** The item's id. */
  id: string
  /** Set by the item while it loads: the frame shows a skeleton instead of an empty card. */
  loading: Ref<boolean>
  /** Set by the item when its data failed: the frame shows the error with a retry button. */
  error: Ref<unknown>
  /**
   * Set by the item when it has nothing to show this viewer (no apps, no mailbox): the frame, title included, is left
   * out of the grid until it has something, except while the user edits the layout.
   */
  empty: Ref<boolean>
  /**
   * Set by the item to put a link in its frame's header, next to the title ("All tickets"), to the page with the whole
   * list. `null` (the default) shows none. Newer than the rest: check it exists (`item.link?.value`) in an item that
   * may run on an older `@frigear-nu/dashboard`.
   */
  link: Ref<DashboardItemLink | null>
  /**
   * Hands the frame functions that say whether the item is loading, failed, has nothing to show and which link goes in
   * its header. The frame calls them when it renders, also on the server once the item's data has loaded, so the page
   * the server sends already has the item's final state; the refs above are only set from a `watchEffect`, which the
   * server runs before the data is there. Call it once, in `setup`. Newer than the rest: check it exists
   * (`item.bind?.(…)`) in an item that may run on an older `@frigear-nu/dashboard`.
   *
   * ```ts
   * const item = useDashboardItem()
   * const { data, status, error, refresh } = useLazyFetch('/api/tickets/me')
   * item.bind({
   *   loading: () => status.value === 'pending' && !data.value,
   *   error: () => data.value ? null : error.value,
   *   empty: () => status.value === 'success' && !data.value?.length,
   *   link: { to: '/dashboard/tickets', label: t('allTickets', 'All tickets') },
   *   showLink: () => !!data.value?.length,
   * })
   * item.onRefresh(refresh)
   * ```
   */
  bind: (sources: DashboardItemSources) => void
  /** What the item handed to `bind`. */
  sources: ShallowRef<DashboardItemSources>
  /** Whether the user collapsed the item. A collapsed item is not rendered. */
  collapsed: ComputedRef<boolean>
  /** The user's settings of this item (stored in their layout). */
  settings: ComputedRef<Record<string, unknown>>
  /** Replaces the user's settings of this item; an empty object clears them. */
  setSettings: (value: Record<string, unknown>) => Promise<void>
  /** Reloads the item: clears `error` and calls the handler registered with `onRefresh`. */
  refresh: () => Promise<void>
  /** Registers what `refresh()` (and the retry button) calls, such as the `refresh` of the item's `useFetch`. */
  onRefresh: (handler: () => unknown) => void
}

export const dashboardItemKey: InjectionKey<DashboardItemContext> = Symbol('dashboard-item')

/** A context for an item rendered outside a dashboard frame (a page of its own, a test): local state only. */
function standalone(): DashboardItemContext {
  let handler: (() => unknown) | undefined
  const error = ref<unknown>(null)
  const settings = ref<Record<string, unknown>>({})
  const sources = shallowRef<DashboardItemSources>({})
  return {
    dashboard: '',
    id: '',
    loading: ref(false),
    error,
    empty: ref(false),
    link: ref(null),
    sources,
    bind: (value) => {
      sources.value = { ...value }
    },
    collapsed: computed(() => false),
    settings: computed(() => settings.value),
    setSettings: async (value) => {
      settings.value = { ...value }
    },
    refresh: async () => {
      error.value = null
      await handler?.()
    },
    onRefresh: (fn) => {
      handler = fn
    },
  }
}

/**
 * The context of the dashboard item being rendered: tell the frame whether the item is loading, failed or has nothing to
 * show and which link goes in its header (`bind`), register a `refresh`, and read or change the user's `settings` of
 * the item.
 *
 * ```ts
 * const item = useDashboardItem()
 * const { data, status, error, refresh } = useLazyFetch('/api/shifts/me/next')
 * item.bind({ loading: () => status.value === 'pending' && !data.value, error: () => error.value })
 * item.onRefresh(refresh)
 * ```
 */
export function useDashboardItem(): DashboardItemContext {
  return inject(dashboardItemKey, null) ?? standalone()
}

/**
 * Given by `<Dashboard>` to its items: each item registers whether it takes a place in the grid and shows its header
 * link, as functions the dashboard calls when it writes its stylesheet (on the server after every item has rendered).
 */
export interface DashboardItemReport {
  /** Whether the item takes a place in the grid. */
  visible: () => boolean
  /** Whether the item's header link shows. */
  linkShown: () => boolean
}

export interface DashboardFrame {
  register: (id: string, report: DashboardItemReport) => void
  unregister: (id: string) => void
}

export const dashboardFrameKey: InjectionKey<DashboardFrame> = Symbol('dashboard-frame')
