<script setup lang="ts">
import { surfaceClass } from '#imports'

/**
 * The placeholder of a dashboard item while it loads: a card with a round icon and two short lines, the shape most
 * items take. Use it in an item that draws its own loading state, so every item loads the same way.
 */
</script>

<template>
  <div
    :class="[surfaceClass, 'flex h-full min-h-24 flex-col gap-4 p-4']"
    aria-busy="true"
  >
    <div class="flex items-center gap-3">
      <USkeleton class="size-10 shrink-0 rounded-full" />
      <div class="flex flex-1 flex-col gap-2">
        <USkeleton class="h-4 w-2/5" />
        <USkeleton class="h-3 w-3/5" />
      </div>
    </div>
    <USkeleton class="h-3 w-1/3" />
  </div>
</template>
