<script setup lang="ts">
// A URL to paste into a shortcut's "Get Contents of URL", with a copy button.
defineProps<{ label: string, value: string }>()
const emit = defineEmits<{ copy: [] }>()
const { t } = useI18n()
</script>

<template>
  <UFormField :label="label">
    <div class="flex gap-2">
      <UInput
        :model-value="value"
        readonly
        class="w-full font-mono"
      />
      <TooltipButton
        icon="i-lucide-copy"
        color="neutral"
        variant="outline"
        :aria-label="t('app.shortcut.copyUrl')"
        :tooltip="t('app.shortcut.copyUrl')"
        @click="emit('copy')"
      />
    </div>
  </UFormField>
</template>
