<script setup lang="ts">
import { computed, ref, useId, useModuleT } from '#imports'

defineOptions({ name: 'OAuthConsentArea' })

/** One area of the consent screen ("Events"): folded to a row, open to the permissions in it. */
const props = defineProps<{
  title: string
  icon: string
  items: { name: string, label: string, description?: string }[]
  /** The user picks what to share: a checkbox for the area and for each of its permissions. */
  selectable?: boolean
  /** The names of the ticked permissions, of every area. */
  selected: string[]
  /** Starts open: the only area of a request. */
  defaultOpen?: boolean
}>()

// Only what changed, not a new selection: the page keeps the one list, so no two areas can overwrite each other.
const emit = defineEmits<{
  toggle: [names: string[], on: boolean]
}>()

const t = useModuleT('oauthServer')
const open = ref(props.defaultOpen)
const contentId = useId()

const ticked = computed(() => props.items.filter(item => props.selected.includes(item.name)).length)
const state = computed(() => ticked.value === 0 ? false : ticked.value === props.items.length ? true : 'indeterminate')
const count = computed(() => props.selectable && ticked.value < props.items.length
  ? `${ticked.value}/${props.items.length}`
  : String(props.items.length))
</script>

<template>
  <li>
    <div class="flex items-center gap-3 pl-4">
      <UCheckbox
        v-if="selectable"
        :model-value="state"
        :aria-label="title"
        @update:model-value="emit('toggle', items.map(item => item.name), $event === true)"
      />
      <button
        type="button"
        class="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-md pr-4 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
        :aria-expanded="open"
        :aria-controls="contentId"
        @click="open = !open"
      >
        <UIcon
          :name="icon"
          class="size-5 shrink-0 text-primary"
        />
        <span class="min-w-0 flex-1 truncate text-sm font-medium text-highlighted">{{ title }}</span>
        <span class="shrink-0 text-xs text-muted tabular-nums">
          <span class="sr-only">{{ t('authorize.permissionCount', 'Permissions: {count}', { count }) }}</span>
          <span aria-hidden="true">{{ count }}</span>
        </span>
        <UIcon
          name="i-lucide-chevron-down"
          class="size-4 shrink-0 text-dimmed transition-transform duration-200 motion-reduce:transition-none"
          :class="open && 'rotate-180'"
        />
      </button>
    </div>
    <UCollapsible
      :id="contentId"
      v-model:open="open"
    >
      <template #content>
        <ul
          class="flex flex-col gap-3 pt-1 pr-4 pb-4"
          :class="selectable ? 'pl-11' : 'pl-12'"
        >
          <li
            v-for="item in items"
            :key="item.name"
          >
            <UCheckbox
              v-if="selectable"
              :model-value="selected.includes(item.name)"
              :label="item.label"
              :description="item.description"
              @update:model-value="emit('toggle', [item.name], $event === true)"
            />
            <div
              v-else
              class="text-sm"
            >
              <p class="break-words text-default">
                {{ item.label }}
              </p>
              <p
                v-if="item.description"
                class="break-words text-muted"
              >
                {{ item.description }}
              </p>
            </div>
          </li>
        </ul>
      </template>
    </UCollapsible>
  </li>
</template>
