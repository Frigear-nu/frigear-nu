<script setup lang="ts">
import type { FormField } from '../../../types'
import { isCountryPhone, renderMarkdown, translate } from '../../utils'
import { computed, useModuleT, useRuntimeConfig } from '#imports'

const props = defineProps<{
  field: FormField
  locale: string
  /** Admin preview: captcha fields render a stub instead of the provider widget. */
  preview?: boolean
  /** Bumped by the form after a failed submit so captcha widgets reset. */
  captchaResetKey?: number
}>()
const model = defineModel<unknown>()
const emit = defineEmits<{
  /** A lookup found answers for other fields (see `FormCompanyLookup`). */
  fill: [values: Record<string, string>, overwrite: boolean]
}>()

const t = useModuleT('forms')

/** Browser autofill hints for types that have an obvious one; an explicit `field.autocomplete` wins. */
const defaultAutocomplete: Partial<Record<FormField['type'], string>> = { email: 'email', tel: 'tel' }

const text = (value: FormField['label']) => translate(value, props.locale) || undefined
const items = computed(() => (props.field.options ?? []).map(option => ({
  value: option.value,
  label: translate(option.label, props.locale) || option.value,
})))
const html = computed(() => renderMarkdown(translate(props.field.content, props.locale)))
/** `description` and `help` are inline Markdown: bold, italic and safe links, no paragraphs. */
const inline = (value: FormField['description']) => {
  const source = translate(value, props.locale)
  return source ? renderMarkdown(source, { inline: true }) : undefined
}
const descriptionHtml = computed(() => inline(props.field.description))
const helpHtml = computed(() => inline(props.field.help))
// The info icon sits right after the label (and its required star) instead of at the far end of the row.
const fieldUi = computed(() => helpHtml.value ? { labelWrapper: 'justify-start gap-1.5' } : undefined)

// A company lookup runs only when the host configured a driver for its country; otherwise the field is a plain text input.
const lookupCountries = (useRuntimeConfig().public.forms as { companyLookup?: { countries?: string[] } } | undefined)?.companyLookup?.countries ?? []
const companyLookup = computed(() => props.field.type === 'text' && props.field.lookup?.type === 'company' && lookupCountries.includes(props.field.lookup.country)
  ? props.field.lookup
  : undefined)

// Checkboxes carry their label next to the box instead of above it.
const isCheckbox = computed(() => props.field.type === 'checkbox')
</script>

<template>
  <!-- eslint-disable vue/no-v-html -- renderMarkdown escapes all input -->
  <div
    v-if="field.type === 'markdown'"
    class="prose prose-sm max-w-none text-muted"
    v-html="html"
  />

  <UFormField
    v-else-if="field.type === 'captcha'"
    :name="field.key"
    :label="text(field.label)"
    :description="descriptionHtml"
    :ui="fieldUi"
  >
    <template
      v-if="descriptionHtml"
      #description
    >
      <span v-html="descriptionHtml" />
    </template>
    <template
      v-if="helpHtml && text(field.label)"
      #hint
    >
      <FormFieldHelp
        :html="helpHtml"
        :label="text(field.label)"
      />
    </template>
    <ClientOnly>
      <FormCaptcha
        v-model="model as string | undefined"
        :field="field"
        :preview="preview"
        :reset-key="captchaResetKey"
      />
      <template #fallback>
        <div class="h-[65px] rounded-md bg-elevated/50" />
      </template>
    </ClientOnly>
  </UFormField>

  <UFormField
    v-else
    :name="field.key"
    :label="isCheckbox ? undefined : text(field.label)"
    :description="isCheckbox ? undefined : descriptionHtml"
    :required="field.required"
    :ui="fieldUi"
  >
    <template
      v-if="!isCheckbox && descriptionHtml"
      #description
    >
      <span v-html="descriptionHtml" />
    </template>
    <template
      v-if="!isCheckbox && helpHtml && text(field.label)"
      #hint
    >
      <FormFieldHelp
        :html="helpHtml"
        :label="text(field.label)"
      />
    </template>
    <UTextarea
      v-if="field.type === 'textarea'"
      v-model="model as string"
      :placeholder="text(field.placeholder)"
      :rows="5"
      class="w-full"
    />
    <USelect
      v-else-if="field.type === 'select'"
      v-model="model as string"
      :items="items"
      :placeholder="text(field.placeholder)"
      class="w-full"
    />
    <URadioGroup
      v-else-if="field.type === 'radio'"
      v-model="model as string"
      :items="items"
    />
    <UCheckbox
      v-else-if="field.type === 'checkbox'"
      v-model="model as boolean"
      :label="text(field.label)"
      :description="descriptionHtml"
    >
      <template
        v-if="helpHtml"
        #label="{ label }"
      >
        {{ label }}
        <FormFieldHelp
          :html="helpHtml"
          :label="label"
          class="ms-1"
        />
      </template>
      <template
        v-if="descriptionHtml"
        #description
      >
        <span v-html="descriptionHtml" />
      </template>
    </UCheckbox>
    <UInputNumber
      v-else-if="field.type === 'number'"
      v-model="model as number"
      :placeholder="text(field.placeholder)"
      class="w-full"
    />
    <UFileUpload
      v-else-if="field.type === 'file'"
      v-model="model as File[]"
      :multiple="field.multiple"
      :accept="field.validation?.accept?.join(',')"
      class="w-full"
    />
    <FormCompanyLookup
      v-else-if="companyLookup"
      v-model="model as string | undefined"
      :lookup="companyLookup"
      :placeholder="text(field.placeholder)"
      @fill="(values, overwrite) => emit('fill', values, overwrite)"
    />
    <FormPhoneInput
      v-else-if="isCountryPhone(field)"
      v-model="model as string | undefined"
      :config="field.phone"
      :locale="locale"
      :placeholder="text(field.placeholder)"
      :country-label="t('field.phoneCountry', 'Country')"
    />
    <UInput
      v-else
      v-model="model as string"
      :type="field.type === 'date' ? 'date' : field.type === 'tel' ? 'tel' : field.type === 'email' ? 'email' : 'text'"
      :inputmode="field.type === 'tel' ? 'tel' : undefined"
      :autocomplete="field.autocomplete ?? defaultAutocomplete[field.type]"
      :placeholder="text(field.placeholder)"
      class="w-full"
    />
  </UFormField>
  <!-- eslint-enable vue/no-v-html -->
</template>
