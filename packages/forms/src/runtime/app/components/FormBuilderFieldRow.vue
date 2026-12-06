<script setup lang="ts">
import type { FormField } from '../../../types'
import { fieldTypeIcons, useFormBuilderLabels } from '../composables/useFormBuilderLabels'
import { computed, useModuleT } from '#imports'

// One field on the builder canvas: draggable, selectable, with move/duplicate/delete actions on hover.
const props = defineProps<{
  field: FormField
  selected: boolean
  dragging?: boolean
  /** A field of a repeatable group: moved with the arrows only, and its actions speak of rows. */
  child?: boolean
  /** Disables "move up" / "move down" where the field cannot go further. */
  isFirst?: boolean
  isLast?: boolean
  /** The saved definition would be rejected because of this field. */
  invalid?: boolean
}>()
const emit = defineEmits<{
  select: []
  dragstart: [event: DragEvent]
  dragend: []
  dragover: [event: DragEvent]
  up: []
  down: []
  duplicate: []
  remove: []
}>()

const t = useModuleT('forms')
const { typeLabel, summary } = useFormBuilderLabels()

const groupFields = computed(() => props.field.type === 'repeat' ? props.field.repeat?.fields.length ?? 0 : undefined)
</script>

<template>
  <div
    :draggable="!child"
    :aria-expanded="selected"
    class="group flex cursor-pointer items-center gap-2 px-2 py-2 hover:bg-elevated"
    :class="[
      selected ? 'rounded-t-md border-b border-default bg-elevated' : 'rounded-md',
      dragging ? 'opacity-40' : '',
    ]"
    @click="emit('select')"
    @dragstart.stop="emit('dragstart', $event)"
    @dragend="emit('dragend')"
    @dragover="emit('dragover', $event)"
  >
    <UIcon
      v-if="!child"
      name="i-lucide-grip-vertical"
      class="size-4 shrink-0 cursor-grab text-muted"
    />
    <UIcon
      :name="fieldTypeIcons[field.type]"
      class="size-4 shrink-0 text-muted"
    />
    <div class="min-w-0 flex-1">
      <p class="truncate text-sm font-medium">
        {{ summary(field) }}<span
          v-if="field.required"
          class="text-error"
        > *</span>
      </p>
      <p class="truncate text-xs text-muted">
        {{ typeLabel(field.type) }}<template v-if="groupFields">
          · {{ groupFields === 1 ? t('builder.repeatFieldCountOne', '1 field per row') : t('builder.repeatFieldCount', '{count} fields per row', { count: groupFields }) }}
        </template> · {{ field.key }}
      </p>
    </div>
    <UBadge
      v-if="invalid"
      color="error"
      variant="subtle"
      size="sm"
      icon="i-lucide-circle-alert"
      :label="t('builder.invalidBadge', 'Needs attention')"
    />
    <UBadge
      v-else-if="groupFields === 0"
      color="warning"
      variant="subtle"
      size="sm"
      :label="t('builder.repeatEmptyBadge', 'No fields yet')"
    />
    <UBadge
      v-if="field.showIf"
      color="neutral"
      variant="subtle"
      size="sm"
      :label="t('builder.conditionalBadge', 'Conditional')"
    />
    <div class="flex shrink-0 opacity-0 focus-within:opacity-100 group-hover:opacity-100">
      <TooltipButton
        color="neutral"
        variant="ghost"
        size="xs"
        icon="i-lucide-chevron-up"
        :disabled="isFirst"
        :tooltip="t('builder.moveUpHint', 'Move this field up')"
        @click.stop="emit('up')"
      />
      <TooltipButton
        color="neutral"
        variant="ghost"
        size="xs"
        icon="i-lucide-chevron-down"
        :disabled="isLast"
        :tooltip="t('builder.moveDownHint', 'Move this field down')"
        @click.stop="emit('down')"
      />
      <TooltipButton
        color="neutral"
        variant="ghost"
        size="xs"
        icon="i-lucide-copy"
        :tooltip="child
          ? t('builder.duplicateRepeatFieldHint', 'Add a copy of this field to every row, right below it')
          : t('builder.duplicateHint', 'Add a copy of this field right below it')"
        @click.stop="emit('duplicate')"
      />
      <TooltipButton
        color="error"
        variant="ghost"
        size="xs"
        icon="i-lucide-trash-2"
        :tooltip="child
          ? t('builder.removeRepeatFieldHint', 'Remove this field and its answers from every row')
          : t('builder.deleteHint', 'Delete this field from the form')"
        @click.stop="emit('remove')"
      />
    </div>
  </div>
</template>
