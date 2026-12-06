<script setup lang="ts">
import type { Condition, ConditionOp, FormField } from '../../../types'
import { translate } from '../../utils'
import { useFormsLocale } from '../composables/useForms'
import { useFormBuilderLabels } from '../composables/useFormBuilderLabels'
import { computed, useModuleT } from '#imports'

const props = defineProps<{
  /** The fields (before this one) a condition may look at. */
  fields: FormField[]
}>()
const model = defineModel<Condition | undefined>()

const t = useModuleT('forms')
const locale = useFormsLocale()
const { summary } = useFormBuilderLabels()
const opNames: Record<ConditionOp, string> = { eq: 'is equal to', neq: 'is not equal to', in: 'is one of', empty: 'is empty', notEmpty: 'has an answer', truthy: 'has an answer' }

/** Operators that compare nothing, so no value is asked for. */
const withoutValue = (op: ConditionOp) => op === 'empty' || op === 'notEmpty' || op === 'truthy'

/**
 * The comparisons that can match the field's answer: a checkbox answers true/false, a file upload or repeatable group a
 * list, so only "is empty" / "has an answer" can match those; "is one of" needs a list of values.
 */
function opsFor(field: FormField | undefined): ConditionOp[] {
  if (!field || field.type === 'checkbox' || field.type === 'file' || field.type === 'repeat') return ['notEmpty', 'empty']
  if (field.type === 'number') return ['eq', 'neq', 'empty', 'notEmpty']
  return ['eq', 'neq', 'in', 'empty', 'notEmpty']
}

const fieldItems = computed(() => props.fields.map(field => ({ value: field.key, label: summary(field), suffix: field.key })))
const target = computed(() => props.fields.find(field => field.key === model.value?.field))
const op = computed<ConditionOp | undefined>(() => model.value?.op === 'truthy' ? 'notEmpty' : model.value?.op)
const opItems = computed(() => opsFor(target.value).map(value => ({
  value,
  label: target.value?.type === 'checkbox' && withoutValue(value)
    ? (value === 'empty' ? t('builder.ops.unchecked', 'is not ticked') : t('builder.ops.checked', 'is ticked'))
    : t(`builder.ops.${value}`, opNames[value]),
})))
const options = computed(() => target.value?.options?.map(option => ({ value: option.value, label: translate(option.label, locale.value) || option.value })))

const text = computed(() => {
  const value = model.value?.value
  return Array.isArray(value) ? value.join(', ') : String(value ?? '')
})
const list = computed(() => Array.isArray(model.value?.value) ? model.value.value.map(String) : [])

function patch(next: Partial<Condition>) {
  const current = model.value ?? { field: props.fields[0]?.key ?? '', op: 'eq' as ConditionOp }
  model.value = { ...current, ...next }
}

/** Picking another field keeps the comparison only when it still fits that field. */
function setField(key: string) {
  const ops = opsFor(props.fields.find(field => field.key === key))
  const keep = op.value && ops.includes(op.value)
  patch({ field: key, op: keep ? op.value! : ops[0]!, value: undefined })
}

function setText(raw: string) {
  patch({ value: model.value?.op === 'in' ? raw.split(',').map(part => part.trim()).filter(Boolean) : raw })
}

function toggle(on: boolean) {
  if (!on) {
    model.value = undefined
    return
  }
  const first = props.fields[0]!
  model.value = { field: first.key, op: opsFor(first)[0]! }
}
</script>

<template>
  <div class="space-y-2">
    <USwitch
      :model-value="!!model"
      :disabled="!fields.length"
      :label="t('builder.conditional', 'Show only if…')"
      :description="fields.length
        ? t('builder.conditionalHint', 'Hide this until an earlier answer matches.')
        : t('builder.noEarlierFields', 'Add a field before this one to use as a condition.')"
      @update:model-value="toggle($event === true)"
    />
    <div
      v-if="model && fields.length"
      class="grid gap-2"
    >
      <USelect
        :model-value="model.field"
        :items="fieldItems"
        :aria-label="t('builder.conditionField', 'Field to check')"
        class="w-full"
        @update:model-value="setField(String($event))"
      >
        <template #item-trailing="{ item }">
          <span class="font-mono text-xs text-muted">{{ item.suffix }}</span>
        </template>
      </USelect>
      <USelect
        :model-value="op"
        :items="opItems"
        :aria-label="t('builder.conditionOp', 'Comparison')"
        class="w-full"
        @update:model-value="patch({ op: $event as ConditionOp, value: undefined })"
      />
      <template v-if="op && !withoutValue(op)">
        <USelectMenu
          v-if="options && op === 'in'"
          :model-value="list"
          :items="options"
          value-key="value"
          multiple
          :placeholder="t('builder.conditionValues', 'Choose values')"
          class="w-full"
          @update:model-value="patch({ value: ($event as string[]) })"
        />
        <USelect
          v-else-if="options"
          :model-value="typeof model.value === 'string' ? model.value : undefined"
          :items="options"
          :placeholder="t('builder.conditionValue', 'Choose a value')"
          class="w-full"
          @update:model-value="patch({ value: String($event) })"
        />
        <UInputNumber
          v-else-if="target?.type === 'number'"
          :model-value="typeof model.value === 'number' ? model.value : undefined"
          :placeholder="t('builder.value', 'Value')"
          class="w-full"
          @update:model-value="patch({ value: $event ?? undefined })"
        />
        <UInput
          v-else
          :model-value="text"
          :placeholder="op === 'in' ? t('builder.valuesHint', 'a, b, c') : t('builder.value', 'Value')"
          class="w-full"
          @update:model-value="setText(String($event))"
        />
      </template>
    </div>
  </div>
</template>
