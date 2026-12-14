<script setup lang="ts">
import { translate } from '../translated'
import type { ContentComponent, ContentComponentProp } from './registry'
import { readMdcAttribute, restAttributes, setMdcRestAttribute } from './syntax'
import type { MdcAttributeValue } from './syntax'
import { computed, ref, useTranslatedLocale, useUiT, watch } from '#imports'

// The attribute form of a component card: a field per registered prop, and the attributes as written (always there,
// so unknown components and props without a field stay editable). `rest` is `[label]{attrs}` of a block or `{attrs}`
// of an inline component; every change rewrites only the attribute it touches.
const props = defineProps<{
  component?: ContentComponent
  disabled?: boolean
}>()
const rest = defineModel<string>({ required: true })

const t = useUiT('contentEditor')
const locale = useTranslatedLocale()
const text = (value: Parameters<typeof translate>[0]) => translate(value, locale.value)

const attributes = computed(() => restAttributes(rest.value))
const valueOf = (prop: ContentComponentProp) => readMdcAttribute(attributes.value, prop.name)

function set(prop: ContentComponentProp, value: MdcAttributeValue) {
  // A switch turned off for a prop that defaults to off is left out rather than written as `:prop="false"`.
  const written = prop.type === 'boolean' && value === false && !prop.default ? undefined : value
  rest.value = setMdcRestAttribute(rest.value, prop.name, written, { json: prop.type === 'json' })
}

function setNumber(prop: ContentComponentProp, value: string | number) {
  const number = typeof value === 'number' ? value : Number.parseFloat(value)
  set(prop, value === '' || Number.isNaN(number) ? undefined : number)
}

const optionsOf = (prop: ContentComponentProp) => (prop.options ?? []).map(option => typeof option === 'string'
  ? { label: option, value: option }
  : { label: text(option.label), value: option.value })

const stringValue = (prop: ContentComponentProp) => {
  const value = valueOf(prop)
  return value === undefined || value === null || typeof value === 'boolean' ? '' : String(value)
}
const placeholderOf = (prop: ContentComponentProp) => prop.default === undefined ? undefined : String(prop.default)

// The raw attributes: typed freely, written back once they are attributes (`{…}` or `[label]{…}`).
const raw = ref(rest.value)
watch(rest, (value) => {
  if (value !== raw.value) raw.value = value
})
const rawInvalid = computed(() => !!raw.value.trim() && !/^[[{]/.test(raw.value))
function setRaw(value: string) {
  raw.value = value
  if (!rawInvalid.value) rest.value = value.trim() ? value : ''
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <template v-if="props.component?.props?.length">
      <UFormField
        v-for="prop in props.component.props"
        :key="prop.name"
        :label="text(prop.label) || prop.name"
        :description="text(prop.description) || undefined"
        :required="prop.required"
        size="sm"
      >
        <USwitch
          v-if="prop.type === 'boolean'"
          :model-value="valueOf(prop) === undefined ? !!prop.default : valueOf(prop) === true || valueOf(prop) === 'true'"
          :disabled="disabled"
          @update:model-value="set(prop, $event)"
        />
        <USelect
          v-else-if="prop.type === 'select'"
          :model-value="stringValue(prop) || undefined"
          :items="optionsOf(prop)"
          :placeholder="placeholderOf(prop)"
          :disabled="disabled"
          class="w-full"
          @update:model-value="set(prop, $event as string)"
        />
        <UInput
          v-else-if="prop.type === 'number'"
          type="number"
          :model-value="stringValue(prop)"
          :placeholder="placeholderOf(prop)"
          :disabled="disabled"
          class="w-full"
          @update:model-value="setNumber(prop, $event)"
        />
        <UTextarea
          v-else-if="prop.type === 'text' || prop.type === 'json'"
          :model-value="stringValue(prop)"
          :placeholder="placeholderOf(prop)"
          :disabled="disabled"
          :rows="prop.type === 'json' ? 3 : 2"
          autoresize
          :class="['w-full', prop.type === 'json' && 'font-mono']"
          @update:model-value="set(prop, String($event))"
        />
        <IconInput
          v-else-if="prop.type === 'icon'"
          :model-value="stringValue(prop)"
          :placeholder="placeholderOf(prop)"
          :disabled="disabled"
          @update:model-value="set(prop, $event || undefined)"
        />
        <UInput
          v-else
          :model-value="stringValue(prop)"
          :placeholder="placeholderOf(prop)"
          :disabled="disabled"
          class="w-full"
          @update:model-value="set(prop, String($event))"
        />
      </UFormField>
    </template>

    <UFormField
      :label="t('attributes', 'Attributes as written')"
      :description="props.component?.props?.length ? undefined : t('attributesHint', 'The attributes in braces, as in Markdown: title=&quot;Hello&quot; and .classes')"
      :error="rawInvalid ? t('attributesInvalid', 'Start with a brace (attributes) or a square bracket (a label)') : undefined"
      size="sm"
    >
      <UInput
        :model-value="raw"
        :disabled="disabled"
        placeholder="{}"
        class="w-full font-mono"
        @update:model-value="setRaw(String($event))"
      />
    </UFormField>
  </div>
</template>
