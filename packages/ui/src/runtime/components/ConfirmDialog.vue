<script lang="ts" setup>
import { useShortcut, useUiT } from '#imports'
// The modal behind `useConfirmDialog()`. Cancel resolves `false`, the confirm button `true`. ⌘↵ (Ctrl+↵ off macOS)
// confirms, except in a destructive dialog, which only a click confirms.
interface ConfirmDialogProps {
  title?: string
  description?: string
  dismissible?: boolean
  confirmText?: string
  cancelText?: string
  /** Styles the confirm button as destructive (red). */
  destructive?: boolean
}

const props = withDefaults(defineProps<ConfirmDialogProps>(), {
  dismissible: false,
})

// A destructive dialog still claims ⌘↵, as a no-op, so the key never reaches a form or page action behind it.
useShortcut(['meta', 'enter'], () => {}, { level: 'overlay', enabled: () => props.destructive })

const emits = defineEmits<{
  close: [value: boolean]
}>()

const t = useUiT('patterns')
const actions = useUiT('actions')
</script>

<template>
  <UModal
    :title="title"
    :description="description"
    :dismissible="dismissible"
    :ui="{ footer: 'justify-end' }"
  >
    <template #footer>
      <UButton
        :label="cancelText || actions('cancel', 'Cancel')"
        color="neutral"
        variant="outline"
        @click="emits('close', false)"
      />
      <TooltipButton
        :label="confirmText || t('confirm', 'Confirm')"
        :color="destructive ? 'error' : 'neutral'"
        :kbds="destructive ? undefined : ['meta', 'enter']"
        shortcut-level="overlay"
        @click="emits('close', true)"
      />
    </template>
  </UModal>
</template>
