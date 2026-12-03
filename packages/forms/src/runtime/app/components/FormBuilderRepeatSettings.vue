<script setup lang="ts">
import type { FormField, RepeatConfig, RepeatField } from '../../../types'
import { createRepeatField } from '../../utils/builder'
import { MAX_REPEAT_FIELDS, MAX_REPEAT_ROWS, repeatFieldTypes } from '../../utils/repeat'
import { fieldTypeIcons, useFormBuilderLabels } from '../composables/useFormBuilderLabels'
import { computed, ref, useModuleT } from '#imports'

const props = defineProps<{ config: RepeatConfig, required?: boolean }>()
const emit = defineEmits<{ 'update:config': [config: RepeatConfig] }>()
defineSlots<{ child: (props: { field: RepeatField, patch: (change: Partial<FormField>) => void }) => unknown }>()

const t = useModuleT('forms')
const { typeLabel, summary } = useFormBuilderLabels()
const openField = ref<number>()
const fieldTypes = computed(() => repeatFieldTypes.map(type => ({
  value: type, label: typeLabel(type), icon: fieldTypeIcons[type],
})))

function patch(change: Partial<RepeatConfig>) {
  emit('update:config', { ...props.config, ...change })
}

function patchField(index: number, change: Partial<FormField>) {
  patch({ fields: props.config.fields.map((field, position) => position === index ? { ...field, ...change, type: field.type } : field) })
}

function addField(type: RepeatField['type'] | undefined) {
  if (!type || props.config.fields.length >= MAX_REPEAT_FIELDS) return
  openField.value = props.config.fields.length
  patch({ fields: [...props.config.fields, createRepeatField(props.config.fields, type)] })
}

function removeField(index: number) {
  openField.value = undefined
  patch({ fields: props.config.fields.filter((_, position) => position !== index) })
}
</script>

<template>
  <div class="space-y-3">
    <USelect
      v-if="!config.fields.length"
      :items="fieldTypes"
      :aria-label="t('builder.selectRepeatField', 'Select field')"
      :placeholder="t('builder.selectRepeatField', 'Select field')"
      class="w-full"
      default-open
      @update:model-value="addField"
    />
    <UCollapsible
      v-for="(field, index) in config.fields"
      :key="index"
      :open="openField === index"
      class="rounded-md border bg-default"
      :class="openField === index ? 'border-primary' : 'border-default'"
      @update:open="openField = $event ? index : undefined"
    >
      <UButton
        type="button"
        color="neutral"
        variant="ghost"
        :icon="fieldTypeIcons[field.type]"
        :trailing-icon="openField === index ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
        :aria-label="`${summary(field)} · ${typeLabel(field.type)} · ${field.key}`"
        block
        :class="openField === index ? 'rounded-t-md rounded-b-none bg-elevated' : ''"
      >
        <span class="min-w-0 flex-1 text-start">
          <span class="block truncate">{{ summary(field) }}</span>
          <span class="block truncate text-xs text-muted">{{ typeLabel(field.type) }} · {{ field.key }}</span>
        </span>
      </UButton>
      <template #content>
        <div class="border-t border-default">
          <slot
            name="child"
            :field="field"
            :patch="(change: Partial<FormField>) => patchField(index, change)"
          />
          <TooltipButton
            v-if="config.fields.length > 1"
            type="button"
            color="error"
            variant="outline"
            icon="i-lucide-trash-2"
            class="mx-3 mb-3"
            :label="t('builder.removeRepeatField', 'Remove child field')"
            :tooltip="t('builder.removeRepeatFieldHint', 'Remove this field from every row')"
            @click="removeField(index)"
          />
        </div>
      </template>
    </UCollapsible>
    <UDropdownMenu
      v-if="config.fields.length"
      :items="fieldTypes.map(item => ({ label: item.label, icon: item.icon, onSelect: () => addField(item.value) }))"
    >
      <TooltipButton
        type="button"
        color="neutral"
        variant="outline"
        icon="i-lucide-plus"
        :disabled="config.fields.length >= MAX_REPEAT_FIELDS"
        :label="t('builder.addRepeatField', 'Add child field')"
        :tooltip="t('builder.addRepeatFieldHint', 'Choose a field to show in every row')"
      />
    </UDropdownMenu>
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
  </div>
</template>
