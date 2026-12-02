<script setup lang="ts">
import type { FormField, RepeatConfig, RepeatField } from '../../../types'
import { createRepeatField } from '../../utils/builder'
import { MAX_REPEAT_FIELDS, MAX_REPEAT_ROWS, repeatFieldTypes } from '../../utils/repeat'
import { useFormBuilderLabels } from '../composables/useFormBuilderLabels'
import { useModuleT } from '#imports'

const props = defineProps<{ config: RepeatConfig, required?: boolean }>()
const emit = defineEmits<{ 'update:config': [config: RepeatConfig] }>()
defineSlots<{ child: (props: { field: RepeatField, patch: (change: Partial<FormField>) => void }) => unknown }>()

const t = useModuleT('forms')
const { typeLabel } = useFormBuilderLabels()

function patch(change: Partial<RepeatConfig>) {
  emit('update:config', { ...props.config, ...change })
}

function patchField(index: number, change: Partial<FormField>) {
  patch({ fields: props.config.fields.map((field, position) => position === index ? { ...field, ...change, type: field.type } : field) })
}

function addField(type: RepeatField['type']) {
  if (props.config.fields.length >= MAX_REPEAT_FIELDS) return
  patch({ fields: [...props.config.fields, createRepeatField(props.config.fields, type)] })
}
</script>

<template>
  <div class="space-y-3">
    <div class="grid grid-cols-2 gap-2">
      <UFormField :label="t('builder.repeatMin', 'Minimum rows')">
        <UInputNumber
          :model-value="config.minRows ?? (required ? 1 : 0)"
          :min="required ? 1 : 0"
          :max="config.maxRows ?? MAX_REPEAT_ROWS"
          class="w-full"
          @update:model-value="patch({ minRows: $event ?? undefined })"
        />
      </UFormField>
      <UFormField :label="t('builder.repeatMax', 'Maximum rows')">
        <UInputNumber
          :model-value="config.maxRows ?? MAX_REPEAT_ROWS"
          :min="Math.max(1, config.minRows ?? 0)"
          :max="MAX_REPEAT_ROWS"
          class="w-full"
          @update:model-value="patch({ maxRows: $event ?? undefined })"
        />
      </UFormField>
    </div>
    <UFormField :label="t('builder.repeatAddLabel', 'Add row button label')">
      <FormBuilderText
        :model-value="config.addLabel"
        @update:model-value="patch({ addLabel: $event })"
      />
    </UFormField>
    <div
      v-for="(field, index) in config.fields"
      :key="index"
      class="space-y-2 border-s border-default ps-3"
    >
      <slot
        name="child"
        :field="field"
        :patch="(change: Partial<FormField>) => patchField(index, change)"
      />
      <TooltipButton
        v-if="config.fields.length > 1"
        type="button"
        color="neutral"
        variant="outline"
        icon="i-lucide-trash-2"
        :label="t('builder.removeRepeatField', 'Remove child field')"
        :tooltip="t('builder.removeRepeatFieldHint', 'Remove this field from every row')"
        @click="patch({ fields: config.fields.filter((_, position) => position !== index) })"
      />
    </div>
    <UDropdownMenu :items="repeatFieldTypes.map(type => ({ label: typeLabel(type), onSelect: () => addField(type) }))">
      <TooltipButton
        type="button"
        color="neutral"
        variant="outline"
        icon="i-lucide-plus"
        :disabled="config.fields.length >= MAX_REPEAT_FIELDS"
        :label="t('builder.addRepeatField', 'Add child field')"
        :tooltip="t('builder.addRepeatFieldHint', 'Choose an input to show in every row')"
      />
    </UDropdownMenu>
  </div>
</template>
