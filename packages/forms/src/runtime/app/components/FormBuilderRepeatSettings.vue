<script setup lang="ts">
import type { FormField, RepeatConfig, RepeatField } from '../../../types'
import { arrayMove } from '../../utils'
import { createRepeatField, duplicateRepeatField } from '../../utils/builder'
import { MAX_REPEAT_FIELDS, MAX_REPEAT_ROWS, repeatFieldTypes } from '../../utils/repeat'
import { fieldTypeIcons, useFormBuilderLabels } from '../composables/useFormBuilderLabels'
import { computed, ref, useModuleT } from '#imports'

// The part of a repeatable group's settings that is its own: the fields every row has (edited like the fields on the
// canvas, a row each that opens its settings) and how many rows visitors can add.
const props = defineProps<{ config: RepeatConfig, required?: boolean }>()
const emit = defineEmits<{ 'update:config': [config: RepeatConfig] }>()
defineSlots<{ child: (props: { field: RepeatField, patch: (change: Partial<FormField>) => void }) => unknown }>()

const t = useModuleT('forms')
const { typeLabel } = useFormBuilderLabels()
const openField = ref<number>()
const full = computed(() => props.config.fields.length >= MAX_REPEAT_FIELDS)
const addItems = computed(() => repeatFieldTypes.map(type => ({
  label: typeLabel(type), icon: fieldTypeIcons[type], onSelect: () => addField(type),
})))

function patch(change: Partial<RepeatConfig>) {
  emit('update:config', { ...props.config, ...change })
}

function patchField(index: number, change: Partial<FormField>) {
  patch({ fields: props.config.fields.map((field, position) => position === index ? { ...field, ...change, type: field.type } : field) })
}

function addField(type: RepeatField['type']) {
  if (full.value) return
  openField.value = props.config.fields.length
  patch({ fields: [...props.config.fields, createRepeatField(props.config.fields, type)] })
}

function moveField(index: number, delta: -1 | 1) {
  const to = index + delta
  if (to < 0 || to >= props.config.fields.length) return
  if (openField.value === index) openField.value = to
  else if (openField.value === to) openField.value = index
  patch({ fields: arrayMove(props.config.fields, index, to) })
}

function duplicateField(index: number) {
  if (full.value) return
  openField.value = index + 1
  patch({ fields: duplicateRepeatField(props.config.fields, index) })
}

function removeField(index: number) {
  openField.value = undefined
  patch({ fields: props.config.fields.filter((_, position) => position !== index) })
}
</script>

<template>
  <div class="space-y-6">
    <section class="space-y-3">
      <div>
        <h4 class="text-sm font-medium">
          {{ t('builder.repeatFieldsTitle', 'Fields in each row') }}
        </h4>
        <p class="text-xs text-muted">
          {{ t('builder.repeatFieldsHint', 'Visitors answer these once per row, for example one row per team member.') }}
        </p>
      </div>

      <FormBuilderEmpty
        v-if="!config.fields.length"
        icon="i-lucide-copy-plus"
        :title="t('builder.repeatEmptyTitle', 'Add the first field of each row')"
        :description="t('builder.repeatEmptyDescription', 'Visitors can fill in the same set of questions several times. Pick the field every row starts with; you can add more and reorder them later.')"
        :items="addItems"
        :label="t('builder.repeatAddFirst', 'Add first field')"
        :tooltip="t('builder.repeatAddFirstHint', 'Choose the field every row starts with')"
      />

      <template v-else>
        <div
          v-for="(field, index) in config.fields"
          :key="index"
          class="rounded-md border bg-default"
          :class="openField === index ? 'border-primary' : 'border-default'"
        >
          <FormBuilderFieldRow
            :field="field"
            :selected="openField === index"
            :is-first="index === 0"
            :is-last="index === config.fields.length - 1"
            child
            @select="openField = openField === index ? undefined : index"
            @up="moveField(index, -1)"
            @down="moveField(index, 1)"
            @duplicate="duplicateField(index)"
            @remove="removeField(index)"
          />
          <slot
            v-if="openField === index"
            name="child"
            :field="field"
            :patch="(change: Partial<FormField>) => patchField(index, change)"
          />
        </div>
        <UDropdownMenu :items="addItems">
          <TooltipButton
            type="button"
            color="neutral"
            variant="outline"
            icon="i-lucide-plus"
            :disabled="full"
            :label="t('builder.addRepeatField', 'Add field to each row')"
            :tooltip="full
              ? t('builder.repeatFieldsFull', 'A row can have at most {max} fields', { max: MAX_REPEAT_FIELDS })
              : t('builder.addRepeatFieldHint', 'Add another field at the end of every row')"
          />
        </UDropdownMenu>
      </template>
    </section>

    <section class="space-y-3">
      <h4 class="text-sm font-medium">
        {{ t('builder.repeatRowsTitle', 'Rows') }}
      </h4>
      <div class="grid grid-cols-2 gap-2">
        <UFormField
          :label="t('builder.repeatMin', 'Minimum rows')"
          :description="required
            ? t('builder.repeatMinRequiredHint', 'At least 1, because the group is required.')
            : t('builder.repeatMinHint', 'Visitors start with this many rows; 0 makes the group optional.')"
        >
          <UInputNumber
            :model-value="config.minRows ?? (required ? 1 : 0)"
            :min="required ? 1 : 0"
            :max="config.maxRows ?? MAX_REPEAT_ROWS"
            class="w-full"
            @update:model-value="patch({ minRows: $event ?? undefined })"
          />
        </UFormField>
        <UFormField
          :label="t('builder.repeatMax', 'Maximum rows')"
          :description="t('builder.repeatMaxHint', 'Visitors cannot add more rows than this.')"
        >
          <UInputNumber
            :model-value="config.maxRows ?? MAX_REPEAT_ROWS"
            :min="Math.max(1, config.minRows ?? 0)"
            :max="MAX_REPEAT_ROWS"
            class="w-full"
            @update:model-value="patch({ maxRows: $event ?? undefined })"
          />
        </UFormField>
      </div>
      <UFormField
        :label="t('builder.repeatAddLabel', 'Add row button label')"
        :description="t('builder.repeatAddLabelHint', 'Leave empty to use “Add row”. Name what a row is, for example “Add team member”.')"
      >
        <FormBuilderText
          :model-value="config.addLabel"
          @update:model-value="patch({ addLabel: $event })"
        />
      </UFormField>
    </section>
  </div>
</template>
