<script setup lang="ts">
import { useModuleT } from '#imports'

// The info icon of a field with `help`: a popover that opens on click, tap or Enter/Space, so it works without a
// pointer that can hover. `html` is already rendered by `renderMarkdown` (escaped, safe links only).
defineProps<{
  html: string
  /** The field's label, for the button's accessible name. */
  label?: string
}>()

const t = useModuleT('forms')
</script>

<template>
  <UPopover :content="{ side: 'top', align: 'start' }">
    <UButton
      icon="i-lucide-info"
      color="neutral"
      variant="link"
      size="xs"
      class="p-0 align-middle"
      :aria-label="label ? t('field.helpFor', 'More about {label}', { label }) : t('field.help', 'More about this field')"
    />
    <template #content>
      <!-- eslint-disable vue/no-v-html -- renderMarkdown escapes all input -->
      <div
        class="max-w-xs p-3 text-sm text-muted"
        v-html="html"
      />
      <!-- eslint-enable vue/no-v-html -->
    </template>
  </UPopover>
</template>
