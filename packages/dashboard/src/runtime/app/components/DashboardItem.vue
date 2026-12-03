<script setup lang="ts">
import { computed, onBeforeUnmount, onErrorCaptured, provide, ref, watch } from 'vue'
import { errorMessage, surfaceClass, useModuleT } from '#imports'
import type { DashboardEntry } from '../composables/useDashboard'
import { dashboardItemKey, type DashboardItemContext } from '../composables/useDashboardItem'
import { useDashboardLayout } from '../composables/useDashboardLayout'
import { setItemSettings, toggleCollapsed } from '../../shared/layout'
import { DASHBOARD_MAX_SIZE, resolveItemSize, type PackPlacement } from '../../shared/pack'
import type { DashboardItemLink, DashboardItemSizeOverride } from '../../../types'
import { getDashboardComponent } from '../utils/components'

/**
 * The frame of one dashboard item: a header with the item's `icon`, its title (a collapse toggle) and the link the item
 * sets (`useDashboardItem().link`, "All tickets"), then the item's component, a skeleton while the item
 * reports `loading`, an error with a retry, and nothing while it reports `empty` or renders nothing at all (a `v-if` on
 * its root, as widgets shared with other widget areas do). An `optional` item stays out of the grid, with no title or
 * skeleton, until it has shown content once, so an item with nothing for this viewer never flashes. Provides
 * `useDashboardItem()` to the component. In `editing` mode it shows the buttons to move, resize and hide the item (the
 * dashboard handles the events).
 *
 * In `DashboardGrid` it goes where `placements` says, for the two- and four-column grid (`<Dashboard>` packs them with
 * `packDashboard`); without them it spans its own width in the grid's flow. It emits `visible` whenever it starts or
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

const loading = ref(false)
const error = ref<unknown>(null)
const empty = ref(false)
const link = ref<DashboardItemLink | null>(null)
const renderKey = ref(0)
let refreshHandler: (() => unknown) | undefined

const collapsed = computed(() => layout.value.collapsed.includes(props.item.id))
const itemContext: DashboardItemContext = {
  dashboard: props.item.dashboard,
  id: props.item.id,
  loading,
  error,
  empty,
  link,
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
const settled = ref(!props.item.optional)
const visible = computed(() => props.editing || !!error.value || (!empty.value && (settled.value ? loading.value || !blank.value : !loading.value && !blank.value)))
watch(() => visible.value && !props.editing, (shown) => {
  if (shown) settled.value = true
}, { immediate: true })
watch(visible, value => emit('visible', value), { immediate: true })

// The size: the grid's placement when there is one, else the item's own width (narrowed to the grid) in the flow.
const size = computed(() => props.item.effectiveSize ?? resolveItemSize(props.item, props.item.customSize))
const style = computed(() => {
  const vars: Record<string, number> = {}
  for (const columns of [2, 4] as const) {
    const at = props.placements?.[columns]
    vars[`--w${columns}`] = at?.w ?? Math.min(size.value.cols, columns)
    vars[`--h${columns}`] = at?.h ?? (collapsed.value ? 1 : size.value.rows)
    if (at) {
      vars[`--c${columns}`] = at.col
      vars[`--r${columns}`] = at.row
    }
  }
  return vars
})

// Resizing starts from what the four-column grid shows (an item may have grown to fill its row), in its units.
const shownCols = computed(() => props.placements?.[4]?.w ?? size.value.cols)
const resizableWidth = computed(() => size.value.minCols < size.value.maxCols)
const resize = (change: DashboardItemSizeOverride) => emit('resize', { ...props.item.customSize, ...change })
</script>

<template>
  <!-- An item with nothing to show (`empty`, or nothing rendered) stays mounted, so it can come back, but takes no place in
       the grid. -->
  <!-- Static classes, so Tailwind sees them: the placement comes in through the CSS variables of `style`. -->
  <div
    v-show="visible"
    :class="[
      'flex min-w-0 flex-col @2xl:[grid-column:var(--c2,auto)/span_var(--w2,1)] @2xl:[grid-row:var(--r2,auto)/span_var(--h2,1)] @4xl:[grid-column:var(--c4,auto)/span_var(--w4,1)] @4xl:[grid-row:var(--r4,auto)/span_var(--h4,1)]',
      surfaceClass,
      editing && 'outline-primary/40 outline-2 outline-offset-2 outline-dashed',
    ]"
    :style="style"
    :data-dashboard-item="item.id"
    :data-dashboard-item-editing="editing || undefined"
  >
    <!-- The header, inside the card's top edge: icon, title (the collapse toggle), the item's link, the edit toolbar. -->
    <div
      v-if="item.title || editing"
      :class="['flex min-h-11 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 px-4 py-2', !collapsed && 'border-default border-b']"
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
        <span class="truncate">{{ item.title }}</span>
        <UIcon
          name="i-lucide-chevron-down"
          :class="['text-dimmed group-hover:text-muted size-4 shrink-0 transition-transform', collapsed && '-rotate-90']"
        />
      </button>
      <span v-else />
      <ULink
        v-if="link && !editing && !collapsed"
        :to="link.to"
        class="text-muted hover:text-primary ms-auto flex shrink-0 items-center gap-1 text-xs font-medium transition-colors"
        data-dashboard-item-link
      >
        {{ link.label || t('item.viewAll', 'View all') }}
        <UIcon
          name="i-lucide-arrow-right"
          class="size-3.5"
        />
      </ULink>
      <div
        v-if="editing"
        class="bg-default ring-default ms-auto flex shrink-0 flex-wrap items-center justify-end gap-0.5 rounded-md p-0.5 ring"
        data-dashboard-item-toolbar
      >
        <template v-if="resizableWidth">
          <TooltipButton
            icon="i-lucide-fold-horizontal"
            size="xs"
            color="neutral"
            variant="ghost"
            :disabled="shownCols <= size.minCols || disabled"
            :aria-label="t('item.narrower', 'Make {title} narrower', { title: label })"
            :tooltip="t('item.narrowerHint', 'Take up one column less')"
            data-dashboard-narrower
            @click="resize({ cols: shownCols - 1 })"
          />
          <TooltipButton
            icon="i-lucide-unfold-horizontal"
            size="xs"
            color="neutral"
            variant="ghost"
            :disabled="shownCols >= size.maxCols || disabled"
            :aria-label="t('item.wider', 'Make {title} wider', { title: label })"
            :tooltip="t('item.widerHint', 'Take up one column more')"
            data-dashboard-wider
            @click="resize({ cols: shownCols + 1 })"
          />
        </template>
        <TooltipButton
          icon="i-lucide-fold-vertical"
          size="xs"
          color="neutral"
          variant="ghost"
          :disabled="size.rows <= 1 || disabled"
          :aria-label="t('item.shorter', 'Make {title} shorter', { title: label })"
          :tooltip="t('item.shorterHint', 'Take up one row less')"
          data-dashboard-shorter
          @click="resize({ rows: size.rows - 1 })"
        />
        <TooltipButton
          icon="i-lucide-unfold-vertical"
          size="xs"
          color="neutral"
          variant="ghost"
          :disabled="size.rows >= DASHBOARD_MAX_SIZE || disabled"
          :aria-label="t('item.taller', 'Make {title} taller', { title: label })"
          :tooltip="t('item.tallerHint', 'Take up one row more')"
          data-dashboard-taller
          @click="resize({ rows: size.rows + 1 })"
        />
        <TooltipButton
          v-if="item.customSize"
          icon="i-lucide-undo-2"
          size="xs"
          color="neutral"
          variant="ghost"
          :disabled="disabled"
          :aria-label="t('item.resetSize', 'Reset the size of {title}', { title: label })"
          :tooltip="t('item.resetSizeHint', 'Go back to the default size of this item')"
          data-dashboard-reset-size
          @click="emit('resize', null)"
        />
        <USeparator
          orientation="vertical"
          class="h-4"
        />
        <TooltipButton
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
          icon="i-lucide-arrow-down"
          size="xs"
          color="neutral"
          variant="ghost"
          :disabled="last || disabled"
          :aria-label="t('item.moveDown', 'Move {title} down', { title: label })"
          :tooltip="t('item.moveDownHint', 'Show this item later on the dashboard')"
          @click="emit('moveDown')"
        />
        <TooltipButton
          icon="i-lucide-eye-off"
          size="xs"
          color="neutral"
          variant="ghost"
          :disabled="disabled"
          :aria-label="t('item.hide', 'Hide {title}', { title: label })"
          :tooltip="t('item.hideHint', 'Move it to Hidden items, where you can show it again')"
          @click="emit('hide')"
        />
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
        v-if="error"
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
          {{ errorMessage(error, t('item.errorHint', 'Something went wrong. Try again in a moment.')) }}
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
        v-if="!error && loading && (settled || editing)"
        data-dashboard-skeleton
      />
      <!-- While editing, an item with nothing for this viewer says so instead of an empty card. -->
      <p
        v-if="editing && !error && !loading && (empty || blank)"
        class="text-muted flex items-center justify-center p-4 text-center text-xs"
        data-dashboard-item-placeholder
      >
        {{ t('item.nothingYet', 'Nothing to show you right now. It appears here when there is.') }}
      </p>
      <div
        v-show="!error && !loading"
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
  </div>
</template>
