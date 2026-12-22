<script setup lang="ts">
import { computed, provide, ref, shallowReactive, shallowRef, watchEffect } from 'vue'
import { surfaceClass, useConfirmDialog, useHead, useModuleT } from '#imports'
import { useDashboard } from '../composables/useDashboard'
import { loadDashboardPreload } from '../composables/useDashboardPreload'
import { dashboardFrameKey, type DashboardItemReport } from '../composables/useDashboardItem'
import { dashboardLayoutCss, layoutDashboard, packRowTemplate } from '../../shared/pack'

/**
 * A named dashboard in the default grid: every item the viewer may see on this platform, in their order. With
 * `editable` (default) the viewer can move, resize, hide and show items and reset the layout. Each item receives its static
 * `props`, then every entry of `context` as a prop. `items` shows only the items with those ids, in that order.
 *
 * The edit mode is `v-model:editing`. With `:edit-button="false"` the page draws its own button to start it (the hub puts
 * it in its heading), reading `canEdit` from the component's ref to know when there is anything to customise.
 *
 * An empty dashboard (no items, none hidden) shows the `empty` slot, by default a short empty state. With
 * `:empty-state="false"` it shows nothing at all and takes no room (a page that has something else to show above it).
 */
const props = withDefaults(defineProps<{
  name: string
  context?: Record<string, unknown>
  editable?: boolean
  /** Draws the button that starts editing, a small icon above the grid. Default `true`. */
  editButton?: boolean
  /** Only the items with these ids, in this order. Default: every item. */
  items?: string[]
  /** Shows the `empty` slot when the dashboard has no items. Default `true`; `false` renders nothing instead. */
  emptyState?: boolean
}>(), { editable: true, editButton: true, items: undefined, emptyState: true })

const editing = defineModel<boolean>('editing', { default: false })

/** Whether there is anything to customise: the viewer may edit and the dashboard has items (shown or hidden). */
const canEdit = ref(false)
const start = () => {
  editing.value = true
}
// Exposed before the dashboard loads (`defineExpose` must come before any `await`).
defineExpose({ canEdit, start })

// The placements go into the page head as one stylesheet, not onto each item: the server renders the head after the
// body, when every item has reported whether it shows, so the first paint already has the final layout. Registered
// before the dashboard loads (`useHead` needs the component instance, gone after an `await`), filled in below.
const layoutCss = shallowRef<() => string>(() => '')

// Which items take a place in the grid, as each item says (`visible`, a function read when the grid is laid out). Read
// lazily, so on the server it is read after every item has rendered, when the head is.
const reports = shallowReactive(new Map<string, DashboardItemReport>())
provide(dashboardFrameKey, {
  register: (id, report) => {
    reports.set(id, report)
  },
  unregister: (id) => {
    reports.delete(id)
  },
})
useHead({ style: [{ key: `dashboard-layout-${props.name}`, textContent: computed(() => layoutCss.value()) }] })

const t = useModuleT('dashboard')
const confirm = useConfirmDialog()
// The items' data, asked for next to the layout. Only the server waits for it (below).
const preload = loadDashboardPreload(props.name, props.items)
const { items, hidden, status, error, persisted, saving, move, hide, show, resize, reset, refresh } = await useDashboard(props.name, () => props.context, { only: () => props.items })
if (import.meta.server) await preload

// Until an item has registered, the same guess the item starts from: an `optional` item stays out until it shows content
// (unless it is collapsed, with no content to check).
const shownItems = computed(() => items.value.filter(item => reports.get(item.id)?.visible() ?? (editing.value || !item.optional || item.collapsed)))

// Where each shown item goes in the grid at each width, in tracks (`layoutDashboard`). A collapsed item is one row tall.
// Sizes are in columns of the four-column grid: the two-column grid halves them (rounding up), and stats that have rows
// of their own share them out evenly (five are three and two), two to a row on one column.
const placements = computed(() => layoutDashboard(shownItems.value.map(item => ({ id: item.id, ...item.effectiveSize, rows: item.collapsed ? 1 : item.effectiveSize.rows, collapsed: item.collapsed }))))
// The item's menu shows and resizes its width in columns of the four-column grid (three tracks each).
const placementsOf = (id: string) => {
  const at = placements.value[4][id]
  return { 4: at ? { ...at, col: Math.floor((at.col - 1) / 3) + 1, w: Math.max(1, Math.round(at.w / 3)) } : undefined }
}
// The row heights: at least 7rem for a row with an expanded item, as tall as the titles for a row of collapsed ones.
const rowTemplates = computed(() => {
  const collapsed = new Set(shownItems.value.filter(item => item.collapsed).map(item => item.id))
  const isCollapsed = (id: string) => collapsed.has(id)
  return { 2: packRowTemplate(placements.value[2], isCollapsed), 4: packRowTemplate(placements.value[4], isCollapsed) }
})

layoutCss.value = () => {
  const shown = new Set(shownItems.value.map(item => item.id))
  const hidden = items.value.filter(item => !shown.has(item.id)).map(item => item.id)
  const hiddenLinks = items.value.filter(item => reports.get(item.id)?.linkShown() === false).map(item => item.id)
  return dashboardLayoutCss(props.name, placements.value, rowTemplates.value, hidden, hiddenLinks)
}

// Loaded, and nothing to show or to show again: with `emptyState: false` the dashboard is left out of the page.
const blank = computed(() => !props.emptyState && status.value !== 'pending' && !error.value && !items.value.length && !hidden.value.length)

watchEffect(() => {
  canEdit.value = props.editable && (items.value.length > 0 || hidden.value.length > 0)
})

async function resetLayout() {
  const ok = await confirm({
    title: t('reset.title', 'Reset layout?'),
    description: t('reset.description', 'Restores the default order and sizes and shows every hidden item. Collapsed items open again.'),
    confirmText: t('reset.confirm', 'Reset layout'),
    destructive: true,
  })
  if (!ok) return
  await reset()
  editing.value = false
}
</script>

<template>
  <div
    :class="blank ? 'hidden' : 'flex flex-col gap-4'"
    :data-dashboard="name"
    :data-dashboard-empty="blank || undefined"
  >
    <!-- Edit mode: a bar that says what can be done, with Reset and Done. Outside it, the small button that starts it. -->
    <div
      v-if="canEdit && editing"
      :class="[surfaceClass, 'flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3']"
      data-dashboard-edit-bar
    >
      <div class="flex min-w-0 flex-1 basis-72 items-start gap-3">
        <span class="bg-primary/10 text-primary ring-primary/25 flex shrink-0 items-center justify-center rounded-full p-2 ring ring-inset">
          <UIcon
            name="i-lucide-layout-panel-left"
            class="size-4"
          />
        </span>
        <div class="min-w-0">
          <p class="text-highlighted text-sm font-semibold">
            {{ t('edit.start', 'Customise dashboard') }}
          </p>
          <p class="text-muted text-xs">
            {{ t('edit.hint', 'Move, resize or hide each item with its arrows and ⋯ menu. Hidden items wait below.') }}
          </p>
          <p
            v-if="!persisted"
            class="text-warning mt-1 text-xs"
            data-dashboard-session-only
          >
            {{ t('edit.sessionOnly', 'Changes last until you reload the page.') }}
          </p>
        </div>
      </div>
      <div class="ms-auto flex shrink-0 items-center gap-2">
        <TooltipButton
          color="neutral"
          variant="outline"
          icon="i-lucide-rotate-ccw"
          :label="t('reset.button', 'Reset layout')"
          :tooltip="t('reset.buttonHint', 'Restore the default order and sizes and show every hidden item')"
          :disabled="saving"
          @click="resetLayout"
        />
        <UButton
          icon="i-lucide-check"
          :label="t('edit.done', 'Done')"
          data-dashboard-edit-done
          @click="editing = false"
        />
      </div>
    </div>
    <div
      v-else-if="canEdit && editButton"
      class="flex items-center justify-end"
    >
      <TooltipButton
        color="neutral"
        variant="ghost"
        size="sm"
        icon="i-lucide-settings-2"
        :tooltip="t('edit.start', 'Customise dashboard')"
        :aria-label="t('edit.start', 'Customise dashboard')"
        data-dashboard-edit
        @click="start"
      />
    </div>

    <DashboardGrid
      v-if="status === 'pending' && !items.length"
      data-dashboard-pending
    >
      <DashboardSkeleton
        v-for="index in (props.items?.length || 4)"
        :key="index"
        class="col-span-2 @2xl:col-span-3"
      />
    </DashboardGrid>

    <UAlert
      v-else-if="error"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      :title="t('error', 'The dashboard could not be loaded.')"
      :actions="[{ label: t('retry', 'Try again'), color: 'neutral', variant: 'outline', icon: 'i-lucide-rotate-cw', onClick: () => refresh() }]"
    />

    <DashboardGrid v-else-if="items.length">
      <DashboardItem
        v-for="(item, index) in items"
        :key="item.id"
        :item="item"
        :context="context"
        :editing="editing"
        :disabled="saving"
        :first="index === 0"
        :last="index === items.length - 1"
        :placements="placementsOf(item.id)"
        placed-by-sheet
        @move-up="move(item.id, index - 1)"
        @move-down="move(item.id, index + 1)"
        @hide="hide(item.id)"
        @resize="resize(item.id, $event)"
      />
    </DashboardGrid>

    <template v-else-if="blank" />

    <slot
      v-else-if="!hidden.length"
      name="empty"
    >
      <UEmpty
        icon="i-lucide-layout-dashboard"
        :title="t('empty.title', 'Nothing here yet')"
        :description="t('empty.description', 'Items appear here when the modules that add them are installed.')"
        variant="naked"
      />
    </slot>

    <EmptyCard
      v-else-if="!editing"
      icon="i-lucide-eye-off"
      :title="t('allHidden.title', 'Every item is hidden')"
      :description="t('allHidden.description', 'Show the items you want to see again.')"
      :action-label="t('edit.start', 'Customise dashboard')"
      @action="start"
    />

    <!-- The tray of hidden items, while editing: one button each to bring it back. -->
    <section
      v-if="editing && hidden.length"
      class="border-accented flex flex-col gap-3 rounded-lg border border-dashed p-4"
      data-dashboard-hidden
    >
      <div class="flex items-center gap-2">
        <UIcon
          name="i-lucide-eye-off"
          class="text-muted size-4 shrink-0"
        />
        <h2 class="text-highlighted text-sm font-semibold">
          {{ t('hidden.title', 'Hidden items') }}
        </h2>
        <UBadge
          color="neutral"
          variant="subtle"
          size="sm"
          :label="String(hidden.length)"
        />
        <p class="text-muted ms-auto hidden text-xs sm:block">
          {{ t('hidden.hint', 'Only you see this tray, and only while you customise.') }}
        </p>
      </div>
      <ul class="flex flex-wrap gap-2">
        <li
          v-for="item in hidden"
          :key="item.id"
        >
          <TooltipButton
            size="sm"
            color="neutral"
            variant="subtle"
            :icon="item.icon || 'i-lucide-eye'"
            :disabled="saving"
            :label="t('hidden.show', 'Show {title}', { title: item.title ?? item.id })"
            :tooltip="t('hidden.showHint', 'Put it back on the dashboard')"
            data-dashboard-show
            @click="show(item.id)"
          />
        </li>
      </ul>
    </section>
  </div>
</template>
