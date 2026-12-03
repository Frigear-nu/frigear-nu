<script setup lang="ts">
import { surfaceClass } from '#imports'

/**
 * A compact empty state in a card: an icon, one line (`title`, with `description` as a quieter line under it) and at
 * most one small action, a link to `to` or the `action` event. Without `actionLabel` it has none, for a state the viewer
 * cannot change. It fills the card it is in and stays short, so an empty item never towers over its neighbours.
 */
defineProps<{
  title: string
  description?: string
  icon?: string
  actionLabel?: string
  to?: string
}>()

const emit = defineEmits<{ action: [] }>()
</script>

<template>
  <div
    :class="[surfaceClass, 'flex h-full flex-wrap items-center gap-x-3 gap-y-2 p-4']"
    data-empty-card
  >
    <span
      v-if="icon"
      class="bg-elevated text-muted ring-default flex size-9 shrink-0 items-center justify-center rounded-full ring ring-inset"
      aria-hidden="true"
    >
      <UIcon
        :name="icon"
        class="size-4"
      />
    </span>
    <div class="flex min-w-0 flex-1 basis-40 flex-col">
      <p class="text-highlighted text-sm font-medium">
        {{ title }}
      </p>
      <p
        v-if="description"
        class="text-muted text-xs"
      >
        {{ description }}
      </p>
    </div>
    <UButton
      v-if="actionLabel"
      :to="to"
      size="xs"
      color="neutral"
      variant="outline"
      trailing-icon="i-lucide-arrow-right"
      :label="actionLabel"
      class="shrink-0"
      @click="emit('action')"
    />
  </div>
</template>
