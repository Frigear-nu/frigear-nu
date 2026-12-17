<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useDebounceFn } from '@vueuse/core'
import { $fetch, useUiT } from '#imports'
import { normalizeIconName, parseIconId, suggestedIcons, toStoredIcon } from '../../shared/icon'

type FormItem = {
  /** Iconify collections to search. Kept for older callers; prefer `libraries`. */
  options?: string[]
}

const props = withDefaults(defineProps<{
  /** Iconify collections to search, e.g. `['lucide']`. Every collection when empty. */
  libraries?: string[]
  formItem?: FormItem
  /** Shown on the field while no icon is chosen. Defaults to "Choose an icon". */
  placeholder?: string
  disabled?: boolean
  /** Shows a button that removes the icon. */
  clearable?: boolean
}>(), {
  formItem: () => ({}),
  clearable: true,
})

/** The chosen icon as `i-<collection>:<name>`, e.g. `i-lucide:star`; `''` without one. */
const model = defineModel<string>({ default: '' })

const t = useUiT('icon')
const COLUMNS = 8
const LIMIT = 96

const libraries = computed<'all' | string[]>(() => {
  if (props.libraries?.length) return props.libraries
  if (props.formItem?.options?.length) return props.formItem.options
  return 'all'
})

const current = computed(() => parseIconId(model.value))
const currentId = computed(() => current.value ? `${current.value.prefix}:${current.value.name}` : '')

const open = ref(false)
const search = ref('')
const query = computed(() => search.value.trim())
const results = ref<string[]>([])
const status = ref<'idle' | 'loading' | 'done' | 'error'>('idle')
const active = ref(0)
const cells = ref<HTMLButtonElement[]>([])
const searchInput = ref<{ inputRef?: HTMLInputElement } | null>(null)

/** An icon id typed or pasted into the search (`lucide:star`, `i-mdi-home`), offered as is. */
const typedId = computed(() => {
  const id = parseIconId(query.value)
  return id ? `${id.prefix}:${id.name}` : ''
})

const searching = computed(() => query.value.length >= 2)

const items = computed(() => {
  const list = searching.value ? results.value : suggestedIcons(libraries.value)
  // The chosen icon comes first, so it is easy to spot and keep.
  if (currentId.value && list.includes(currentId.value)) return [currentId.value, ...list.filter(id => id !== currentId.value)]
  return list
})

let request = 0
async function fetchIcons(text: string) {
  const mine = ++request
  try {
    const params = new URLSearchParams({ query: text, limit: String(LIMIT) })
    if (libraries.value !== 'all') params.set('prefixes', libraries.value.join(','))
    const data = await $fetch<{ icons?: string[] }>(`https://api.iconify.design/search?${params}`)
    if (mine !== request) return
    results.value = data.icons ?? []
    status.value = 'done'
  }
  catch {
    if (mine !== request) return
    results.value = []
    status.value = 'error'
  }
}

const debouncedFetch = useDebounceFn(fetchIcons, 250)

watch(query, (text) => {
  active.value = 0
  // A typed id is offered as is; searching for it would only add a confusing "no icons match".
  if (text.length < 2 || parseIconId(text)) {
    request++
    results.value = []
    status.value = 'idle'
    return
  }
  status.value = 'loading'
  debouncedFetch(text)
})

function retry() {
  status.value = 'loading'
  fetchIcons(query.value)
}

// Start each opening fresh; clearing on close would swap the grid while the popover fades out.
watch(open, (value) => {
  if (value) search.value = ''
})

const trigger = ref<{ $el?: HTMLElement } | null>(null)

function pick(id: string) {
  model.value = toStoredIcon(id)
  open.value = false
  // The focused cell goes away with the popover; hand focus back to the field.
  nextTick(() => trigger.value?.$el?.focus())
}

function clear() {
  model.value = ''
}

// Roving focus over the grid: arrows move, Enter/Space pick (native button click), Home/End jump.

function focusCell(index: number) {
  if (!items.value.length) return
  active.value = Math.max(0, Math.min(items.value.length - 1, index))
  nextTick(() => cells.value[active.value]?.focus())
}

function onGridKey(event: KeyboardEvent) {
  const moves: Record<string, number> = {
    ArrowRight: 1,
    ArrowLeft: -1,
    ArrowDown: COLUMNS,
    ArrowUp: -COLUMNS,
  }
  if (event.key === 'Home') focusCell(0)
  else if (event.key === 'End') focusCell(items.value.length - 1)
  else if (event.key === 'ArrowUp' && active.value < COLUMNS) searchInput.value?.inputRef?.focus()
  else if (event.key in moves) focusCell(active.value + moves[event.key]!)
  else return
  event.preventDefault()
}

function onSearchEnter() {
  if (typedId.value) pick(typedId.value)
  else if (items.value.length && (searching.value ? status.value === 'done' : true)) pick(items.value[0]!)
}

const triggerLabel = computed(() => currentId.value
  ? t('changeLabel', 'Icon: {name}. Choose another icon', { name: currentId.value })
  : t('chooseLabel', 'Choose an icon'))

const heading = computed(() => {
  if (!searching.value) return items.value.length ? t('suggested', 'Suggested') : ''
  if (status.value === 'done' && results.value.length) {
    return results.value.length >= LIMIT
      ? t('manyResults', 'First {count} icons, type more to narrow it down', { count: LIMIT })
      : t('results', '{count} icons', { count: results.value.length })
  }
  return ''
})
</script>

<template>
  <div class="flex items-center gap-1 w-full min-w-0">
    <UPopover
      v-model:open="open"
      :content="{ side: 'bottom', align: 'start', sideOffset: 4 }"
      :ui="{ content: 'z-auto' }"
      :disabled="disabled"
    >
      <UButton
        ref="trigger"
        color="neutral"
        variant="outline"
        :disabled="disabled"
        :aria-label="triggerLabel"
        class="flex-1 min-w-0 justify-start gap-2 ps-1.5"
      >
        <span
          class="flex items-center justify-center size-6 rounded bg-elevated shrink-0"
          :class="model ? 'text-default' : 'text-dimmed'"
        >
          <UIcon
            :name="model ? normalizeIconName(model) : 'i-lucide-shapes'"
            class="size-4"
          />
        </span>
        <span
          v-if="current"
          class="truncate font-normal"
        >
          {{ current.name }}
          <span class="text-dimmed">· {{ current.prefix }}</span>
        </span>
        <span
          v-else-if="model"
          class="truncate font-normal"
        >{{ model }}</span>
        <span
          v-else
          class="truncate font-normal text-dimmed"
        >{{ placeholder ?? t('choose', 'Choose an icon') }}</span>
        <UIcon
          name="i-lucide-chevron-down"
          class="ms-auto size-4 shrink-0 text-dimmed transition-transform"
          :class="open && 'rotate-180'"
        />
      </UButton>

      <template #content>
        <div class="flex flex-col w-[min(22rem,calc(100vw-2rem))]">
          <div class="p-2 border-b border-default">
            <UInput
              ref="searchInput"
              v-model="search"
              icon="i-lucide-search"
              :placeholder="t('searchPlaceholder', 'Search icons, e.g. calendar, user, heart')"
              :aria-label="t('search', 'Search icons')"
              :loading="status === 'loading'"
              autofocus
              class="w-full"
              @keydown.down.prevent="focusCell(0)"
              @keydown.enter.prevent="onSearchEnter"
            />
          </div>

          <div class="p-2 max-h-72 overflow-y-auto flex flex-col gap-2">
            <button
              v-if="typedId"
              type="button"
              class="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-start hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
              @click="pick(typedId)"
            >
              <UIcon
                :name="toStoredIcon(typedId)"
                class="size-5 shrink-0"
              />
              <span class="truncate">{{ t('useTyped', 'Use {name}', { name: typedId }) }}</span>
            </button>

            <p
              v-if="heading"
              class="px-1 text-xs text-muted"
            >
              {{ heading }}
            </p>

            <div
              v-if="status === 'loading'"
              class="grid grid-cols-8 gap-1"
            >
              <USkeleton
                v-for="n in 16"
                :key="n"
                class="aspect-square rounded-md"
              />
            </div>

            <div
              v-else-if="status === 'error'"
              class="flex flex-col items-center gap-2 py-4 text-center"
            >
              <p class="text-sm text-muted">
                {{ t('error', 'Couldn’t load icons. Check your connection.') }}
              </p>
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-refresh-cw"
                :label="t('retry', 'Try again')"
                @click="retry"
              />
            </div>

            <div
              v-else-if="items.length"
              role="listbox"
              :aria-label="heading || t('search', 'Search icons')"
              class="grid grid-cols-8 gap-1"
              @keydown="onGridKey"
            >
              <UTooltip
                v-for="(id, index) in items"
                :key="id"
                :text="id"
                :delay-duration="250"
              >
                <button
                  :ref="(el) => { if (el) cells[index] = el as HTMLButtonElement }"
                  type="button"
                  role="option"
                  :aria-selected="id === currentId"
                  :aria-label="id"
                  :tabindex="index === active ? 0 : -1"
                  class="flex aspect-square items-center justify-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-primary"
                  :class="id === currentId ? 'bg-primary/10 text-primary ring-1 ring-primary' : 'text-default hover:bg-elevated'"
                  @click="pick(id)"
                  @focus="active = index"
                >
                  <UIcon
                    :name="toStoredIcon(id)"
                    class="size-5"
                  />
                </button>
              </UTooltip>
            </div>

            <p
              v-else-if="!searching && !typedId"
              class="py-4 text-center text-sm text-muted"
            >
              {{ t('typeToSearch', 'Type a word to search, e.g. calendar') }}
            </p>

            <p
              v-else-if="searching && status === 'done'"
              class="py-4 text-center text-sm text-muted"
            >
              {{ t('noResults', 'No icons match “{query}”. Try another English word.', { query }) }}
            </p>
          </div>

          <div class="flex items-center gap-2 border-t border-default px-3 py-2 text-xs text-dimmed">
            <span class="truncate">
              {{ model ? t('current', 'Chosen: {name}', { name: currentId || model }) : t('hint', 'Click an icon to choose it') }}
            </span>
            <span
              v-if="libraries !== 'all'"
              class="ms-auto shrink-0 truncate"
            >{{ t('libraries', 'From {list}', { list: libraries.join(', ') }) }}</span>
          </div>
        </div>
      </template>
    </UPopover>

    <TooltipButton
      v-if="clearable && model && !disabled"
      color="neutral"
      variant="ghost"
      icon="i-lucide-x"
      :aria-label="t('remove', 'Remove icon')"
      :tooltip="t('removeHint', 'Removes the icon from this field')"
      @click="clear"
    />
  </div>
</template>
