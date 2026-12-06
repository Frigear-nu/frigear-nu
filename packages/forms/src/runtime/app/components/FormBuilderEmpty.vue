<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'

// The guided start of an empty list of fields (a step, a repeatable group): what goes here, and one menu to add the
// first field.
defineProps<{
  icon: string
  title: string
  description: string
  /** The field types to choose from. */
  items: DropdownMenuItem[]
  label: string
  tooltip: string
}>()
</script>

<template>
  <UEmpty
    :icon="icon"
    :title="title"
    :description="description"
    variant="soft"
    size="sm"
  >
    <template #actions>
      <UDropdownMenu
        :items="items"
        :content="{ align: 'center' }"
      >
        <TooltipButton
          type="button"
          icon="i-lucide-plus"
          trailing-icon="i-lucide-chevron-down"
          :label="label"
          :tooltip="tooltip"
        />
      </UDropdownMenu>
    </template>
  </UEmpty>
</template>
