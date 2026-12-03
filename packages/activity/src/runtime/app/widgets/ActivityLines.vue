<script setup lang="ts">
import type { ActivityItemDto } from '../../../types'
import { useActivityItem, useFormat } from '#imports'

defineOptions({ name: 'ActivityLines' })

// The lines of a feed, as `<li>`s for a list card: the action's label (from the recording module's own locale files,
// `audit.actions.<action>`), who did it, what it was done to and when. A group of repeats says how many.
defineProps<{ items: ActivityItemDto[] }>()

const format = useFormat()
const { label, details } = useActivityItem()
const when = (value: string) => format.dateTime(value, { dateStyle: 'short', timeStyle: 'short' })
</script>

<template>
  <li
    v-for="item in items"
    :key="item.id"
    class="flex items-center gap-3"
    data-activity-item
  >
    <UIcon
      :name="item.icon"
      class="text-muted size-4 shrink-0"
    />
    <div class="min-w-0 flex-1">
      <p class="text-highlighted truncate font-medium">
        {{ label(item) }}
      </p>
      <p class="text-muted truncate text-xs">
        {{ details(item) }}
      </p>
    </div>
    <time
      class="text-muted shrink-0 text-xs tabular-nums"
      :datetime="item.createdAt"
    >{{ when(item.createdAt) }}</time>
  </li>
</template>
