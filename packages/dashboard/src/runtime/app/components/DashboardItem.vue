<script setup lang="ts">
import { computed, defineAsyncComponent, inject, markRaw, onBeforeUnmount, onErrorCaptured, provide, ref, shallowRef, watch } from 'vue'
import { errorMessage, surfaceClass, useModuleT } from '#imports'
import type { DashboardEntry } from '../composables/useDashboard'
import { dashboardFrameKey, dashboardItemKey, type DashboardItemContext, type DashboardItemSources } from '../composables/useDashboardItem'
import { useDashboardLayout } from '../composables/useDashboardLayout'
import { setItemSettings, toggleCollapsed } from '../../shared/layout'
import { DASHBOARD_MAX_SIZE, resolveItemSize, type PackPlacement } from '../../shared/pack'
import type { DropdownMenuItem } from '@nuxt/ui'
import type { DashboardItemLink, DashboardItemSizeOverride } from '../../../types'
import { getDashboardComponent } from '../utils/components'
import DashboardItemHeaderLink from './DashboardItemHeaderLink.vue'

/**
 * The frame of one dashboard item: a header with the item's `icon`, its title (a collapse toggle) and the link the item
 * sets (`useDashboardItem().link`, "All tickets"), then the item's component, a skeleton while the item
 * reports `loading`, an error with a retry, and nothing while it reports `empty` or renders nothing at all (a `v-if` on
 * its root, as widgets shared with other widget areas do). An `optional` item stays out of the grid, with no title or
 * skeleton, until it has shown content once, so an item with nothing for this viewer never flashes. Provides
 * `useDashboardItem()` to the component. In `editing` mode its header shows buttons to move the item up and down and a
 * menu to resize and hide it (the dashboard handles the events).
 *
 * In `DashboardGrid` it goes where `placements` says, for the two- and four-column grid (`<Dashboard>` packs them with
 * `packDashboard`, and with `placed-by-sheet` sets them in a stylesheet instead); without them it spans its own width in
 * the grid's flow. It emits `visible` whenever it starts or
 * stops taking a place in the grid, so the dashboard packs only the items that show.
 */
const props = defineProps<{
  item: DashboardEntry
  context?: Record<string, unknown>
  editing?: boolean
  /** Disables the edit buttons, while a layout change is being saved. */
  disabled?: boolean
  first?: boolean
  last?: boolean
  /** Where the item goes in the two- and four-column grid: 1-based column and row, width and height. */
  placements?: { 2?: PackPlacement, 4?: PackPlacement }
  /**
   * The placement is set by a stylesheet of the dashboard (`dashboardLayoutCss`), not on the element: the item sets no
   * grid variables of its own, so its HTML is the same before and after the dashboard packs it again.
   */
  placedBySheet?: boolean
}>()

const emit = defineEmits<{
  moveUp: []
  moveDown: []
  hide: []
  /** A new size for the item (columns of the four-column grid, rows), `null` for its size hint. */
  resize: [size: DashboardItemSizeOverride | null]
  /** Whether the item takes a place in the grid. */
  visible: [visible: boolean]
}>()

const t = useModuleT('dashboard')
const { layout, saving, update } = useDashboardLayout(props.item.dashboard)
const component = computed(() => getDashboardComponent(props.item.dashboard, props.item.id))
const label = computed(() => props.item.title ?? props.item.id)
// The header link loads after the item's own (lazily loaded) component, so it renders after that component has started
// and bound its link, on the server and while the browser hydrates alike.
const headerLink = computed(() => {
  const loader = (component.value as { __asyncLoader?: () => Promise<unknown> } | undefined)?.__asyncLoader
  return markRaw(defineAsyncComponent(async () => {
    await loader?.()
    return DashboardItemHeaderLink
  }))
})

const loading = ref(false)
const error = ref<unknown>(null)
const empty = ref(false)
const link = ref<DashboardItemLink | null>(null)
const renderKey = ref(0)
const sources = shallowRef<DashboardItemSources>({})
let refreshHandler: (() => unknown) | undefined

const collapsed = computed(() => layout.value.collapsed.includes(props.item.id))
const itemContext: DashboardItemContext = {
  dashboard: props.item.dashboard,
  id: props.item.id,
  loading,
  error,
  empty,
  link,
  sources,
  bind(value) {
    sources.value = { ...value }
  },
  collapsed,
  settings: computed(() => layout.value.settings?.[props.item.id] ?? {}),
  setSettings: value => update(current => setItemSettings(current, props.item.id, value)),
  async refresh() {
    error.value = null
    // An item that registered nothing (or failed while rendering) is mounted again.
    if (refreshHandler) await refreshHandler()
    else renderKey.value++
  },
  onRefresh(handler) {
    refreshHandler = handler
  },
}
provide(dashboardItemKey, itemContext)

// What the frame shows: what the item handed to `bind`, read when the frame renders, else the refs it sets. An error
// caught while rendering (`onErrorCaptured`) wins.
const shownLoading = computed(() => sources.value.loading ? sources.value.loading() : loading.value)
const shownError = computed(() => error.value ?? (sources.value.error ? sources.value.error() ?? null : null))
const shownEmpty = computed(() => sources.value.empty ? sources.value.empty() : empty.value)
const shownLink = computed(() => sources.value.link ?? link.value)
const linkShown = computed(() => sources.value.showLink ? sources.value.showLink() : true)

// An item that throws while rendering shows its own error state instead of breaking the dashboard.
onErrorCaptured((cause) => {
  error.value = cause
  return false
})

const toggle = () => update(current => toggleCollapsed(current, props.item.id))

// Whether the component currently renders nothing (only comment or blank text nodes), watched as it changes. Kept while
// the item is collapsed, so collapsing never makes a hidden item appear. An `optional` item counts as blank until it is
// checked, so the server and the first client render leave it out (a collapsed one renders no content to check).
const blank = ref(!!props.item.optional && !collapsed.value)
const content = ref<HTMLElement | null>(null)
let observer: MutationObserver | undefined
const check = () => {
  if (content.value) blank.value = content.value.childElementCount === 0 && !content.value.textContent?.trim()
}
watch(content, (element) => {
  observer?.disconnect()
  if (!element || typeof MutationObserver === 'undefined') return
  check()
  observer = new MutationObserver(check)
  observer.observe(element, { childList: true, subtree: true, characterData: true })
}, { flush: 'post' })
onBeforeUnmount(() => observer?.disconnect())

// Whether the item has been in the grid: from then on it shows a skeleton while it reloads. An `optional` item starts
// unsettled, hidden while it loads, until it has something to show.
// An item that binds `empty` says itself whether it has content, so its rendered markup is not checked.
const settled = ref(!props.item.optional)
const isBlank = computed(() => !sources.value.empty && blank.value)
const visible = computed(() => props.editing || !!shownError.value || (!shownEmpty.value && (settled.value ? shownLoading.value || !isBlank.value : !shownLoading.value && !isBlank.value)))
watch(() => visible.value && !props.editing, (shown) => {
  if (shown) settled.value = true
}, { immediate: true })
watch(visible, value => emit('visible', value), { immediate: true })

// In a `<Dashboard>`, the dashboard reads `visible` and `linkShown` itself for its stylesheet: on the server that is
// after this item's component has loaded, so the page it sends has the final layout and links.
const frame = inject(dashboardFrameKey, null)
frame?.register(props.item.id, { visible: () => visible.value, linkShown: () => linkShown.value })
onBeforeUnmount(() => frame?.unregister(props.item.id))

// The size: the grid's placement when there is one, else the item's own width (narrowed to the grid) in the flow.
const size = computed(() => props.item.effectiveSize ?? resolveItemSize(props.item, props.item.customSize))
const style = computed(() => {
  const vars: Record<string, number> = {}
  if (props.placedBySheet) return vars
  // `placements` are in columns; the grid has three tracks to a column.
  for (const columns of [2, 4] as const) {
    const at = props.placements?.[columns]
    vars[`--w${columns}`] = (at?.w ?? Math.min(size.value.cols, columns)) * 3
    vars[`--h${columns}`] = at?.h ?? (collapsed.value ? 1 : size.value.rows)
    if (at) {
      vars[`--c${columns}`] = (at.col - 1) * 3 + 1
      vars[`--r${columns}`] = at.row
    }
  }
  return vars
})

// Resizing starts from what the four-column grid shows (an item may have grown to fill its row), in its units.
const shownCols = computed(() => props.placements?.[4]?.w ?? size.value.cols)
const resizableWidth = computed(() => size.value.minCols < size.value.maxCols)
const resize = (change: DashboardItemSizeOverride) => emit('resize', { ...props.item.customSize, ...change })

// The edit menu: moving, the size (width only when the item may change it), then hiding, in a group of its own. Each entry says
// what it does; the current size is the group's label.
const menuItems = computed<DropdownMenuItem[][]>(() => {
  const sizing: DropdownMenuItem[] = [
    { type: 'label', label: t('item.size', 'Size {cols} × {rows}', { cols: shownCols.value, rows: size.value.rows }) },
  ]
  if (resizableWidth.value) {
    sizing.push(
      { label: t('item.narrowerShort', 'Narrower'), icon: 'i-lucide-fold-horizontal', disabled: shownCols.value <= size.value.minCols, onSelect: () => resize({ cols: shownCols.value - 1 }) },
      { label: t('item.widerShort', 'Wider'), icon: 'i-lucide-unfold-horizontal', disabled: shownCols.value >= size.value.maxCols, onSelect: () => resize({ cols: shownCols.value + 1 }) },
    )
  }
  sizing.push(
    { label: t('item.shorterShort', 'Shorter'), icon: 'i-lucide-fold-vertical', disabled: size.value.rows <= 1, onSelect: () => resize({ rows: size.value.rows - 1 }) },
    { label: t('item.tallerShort', 'Taller'), icon: 'i-lucide-unfold-vertical', disabled: size.value.rows >= DASHBOARD_MAX_SIZE, onSelect: () => resize({ rows: size.value.rows + 1 }) },
  )
  if (props.item.customSize) {
    sizing.push({ label: t('item.resetSizeShort', 'Default size'), icon: 'i-lucide-undo-2', onSelect: () => emit('resize', null) })
  }
  // Moving, also on the arrows: a narrow card hides them so its title stays readable.
  const moving: DropdownMenuItem[] = [
    { label: t('item.moveUpShort', 'Move up'), icon: 'i-lucide-arrow-up', disabled: props.first, onSelect: () => emit('moveUp') },
    { label: t('item.moveDownShort', 'Move down'), icon: 'i-lucide-arrow-down', disabled: props.last, onSelect: () => emit('moveDown') },
  ]
  return [moving, sizing, [{ label: t('item.hideShort', 'Hide'), icon: 'i-lucide-eye-off', onSelect: () => emit('hide') }]]
})
</script>

<template>
  <!-- An item with nothing to show (`empty`, or nothing rendered) stays mounted, so it can come back, but takes no place in
       the grid. -->
  <!-- Static classes, so Tailwind sees them: the placement comes in through the CSS variables of `style`. -->
  <!-- Placed by the dashboard's stylesheet (`placed-by-sheet`), the stylesheet also hides it, so the server's HTML is
       the same as the browser's. -->
  <div
    v-show="placedBySheet || visible"
    :class="[
      'group/item @container relative flex min-w-0 flex-col [grid-column:span_var(--w1,2)] @2xl:[grid-column:var(--c2,auto)/span_var(--w2,3)] @2xl:[grid-row:var(--r2,auto)/span_var(--h2,1)] @4xl:[grid-column:var(--c4,auto)/span_var(--w4,3)] @4xl:[grid-row:var(--r4,auto)/span_var(--h4,1)]',
      surfaceClass,
      editing && 'outline-primary/40 outline-2 outline-offset-2 outline-dashed',
    ]"
    :style="style"
    :data-dashboard-item="item.id"
    :data-dashboard-item-editing="editing || undefined"
  >
    <!-- The header, inside the card's top edge: icon, title (the collapse toggle); the item's link is drawn in it (below).
         In edit mode it also holds the item's controls: move up and down, and one menu for its size and hiding, so
         editing adds no band of its own and the content stays where it was. -->
    <div
      v-if="item.title || editing"
      :class="['flex min-h-11 items-center justify-between gap-2 py-2 ps-4 group-has-[>[data-dashboard-item-link]]/item:pe-36', editing ? 'pe-2' : 'pe-4', (!collapsed || editing) && 'border-default border-b']"
      data-dashboard-item-header
    >
      <button
        v-if="item.title"
        type="button"
        class="group text-highlighted focus-visible:outline-primary flex min-w-0 items-center gap-2 rounded-md text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2"
        :aria-expanded="!collapsed"
        :disabled="saving"
        :aria-label="collapsed ? t('item.expand', 'Expand {title}', { title: label }) : t('item.collapse', 'Collapse {title}', { title: label })"
        @click="toggle"
      >
        <span
          v-if="item.icon"
          class="bg-primary/10 text-primary flex size-6 shrink-0 items-center justify-center rounded-md"
          data-dashboard-item-icon
        >
          <UIcon
            :name="item.icon"
            class="size-3.5"
          />
        </span>
        <span
          class="line-clamp-2 text-start break-words hyphens-auto"
          :title="item.title"
        >{{ item.title }}</span>
        <UIcon
          name="i-lucide-chevron-down"
          :class="['text-dimmed group-hover:text-muted size-4 shrink-0 transition-transform @max-3xs:hidden', collapsed && '-rotate-90']"
        />
      </button>
      <span
        v-else
        class="text-muted truncate text-sm"
      >{{ label }}</span>
      <!-- On a narrow card the arrows make way for the title: moving is in the ⋯ menu too. -->
      <div
        v-if="editing"
        class="flex shrink-0 items-center gap-0.5"
        data-dashboard-item-toolbar
      >
        <TooltipButton
          class="@max-xs:hidden"
          icon="i-lucide-arrow-up"
          size="xs"
          color="neutral"
          variant="ghost"
          :disabled="first || disabled"
          :aria-label="t('item.moveUp', 'Move {title} up', { title: label })"
          :tooltip="t('item.moveUpHint', 'Show this item earlier on the dashboard')"
          @click="emit('moveUp')"
        />
        <TooltipButton
          class="@max-xs:hidden"
          icon="i-lucide-arrow-down"
          size="xs"
          color="neutral"
          variant="ghost"
          :disabled="last || disabled"
          :aria-label="t('item.moveDown', 'Move {title} down', { title: label })"
          :tooltip="t('item.moveDownHint', 'Show this item later on the dashboard')"
          @click="emit('moveDown')"
        />
        <UDropdownMenu
          :items="menuItems"
          :content="{ align: 'end' }"
          :disabled="disabled"
        >
          <TooltipButton
            icon="i-lucide-ellipsis"
            size="xs"
            color="neutral"
            variant="ghost"
            :disabled="disabled"
            :aria-label="t('item.menu', 'Move, resize or hide {title}', { title: label })"
            :tooltip="t('item.menuHint', 'Move, resize or hide this item')"
            data-dashboard-item-menu
          />
        </UDropdownMenu>
      </div>
    </div>

    <!-- The body fills the rest of the card, and so does the item's component. A card the component draws itself
         (StatCard, ListCard, a surface of its own) loses its frame here: the item's card is the frame. -->
    <div
      v-if="!collapsed"
      class="flex min-h-0 flex-1 flex-col *:flex-1 *:rounded-none! *:bg-transparent! *:shadow-none! *:ring-0!"
      data-dashboard-item-body
    >
      <div
        v-if="shownError"
        class="flex flex-col items-start gap-2 p-4"
        role="alert"
      >
        <div class="flex items-center gap-2">
          <UIcon
            name="i-lucide-circle-alert"
            class="text-error size-4 shrink-0"
          />
          <p class="text-highlighted text-sm font-medium">
            {{ t('item.error', '{title} could not be loaded.', { title: label }) }}
          </p>
        </div>
        <p class="text-muted text-xs">
          {{ errorMessage(shownError, t('item.errorHint', 'Something went wrong. Try again in a moment.')) }}
        </p>
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide-rotate-cw"
          :label="t('item.retry', 'Try again')"
          @click="itemContext.refresh()"
        />
      </div>
      <DashboardSkeleton
        v-if="!shownError && shownLoading && (settled || editing)"
        data-dashboard-skeleton
      />
      <!-- While editing, an item with nothing for this viewer says so instead of an empty card. -->
      <p
        v-if="editing && !shownError && !shownLoading && (shownEmpty || isBlank)"
        class="text-muted flex items-center justify-center p-4 text-center text-xs"
        data-dashboard-item-placeholder
      >
        {{ t('item.nothingYet', 'Nothing to show you right now. It appears here when there is.') }}
      </p>
      <div
        v-show="!shownError && !shownLoading"
        ref="content"
        class="flex min-h-0 flex-col *:flex-1 *:rounded-none! *:bg-transparent! *:shadow-none! *:ring-0!"
      >
        <component
          :is="component"
          :key="renderKey"
          v-bind="{ ...item.props, ...context }"
        />
      </div>
    </div>
    <!-- The item's link ("All tickets"), drawn at the end of the header. It comes after the body in the HTML because the
         item binds it in `setup`, after the header has rendered. In a `<Dashboard>`, its stylesheet hides it while
         `showLink` says no. -->
    <component
      :is="headerLink"
      v-if="item.title && !editing && !collapsed"
      :link="() => shownLink"
      :shown="frame ? undefined : () => linkShown"
    />
  </div>
</template>
