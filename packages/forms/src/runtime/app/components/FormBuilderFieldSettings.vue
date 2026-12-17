<script setup lang="ts">
import type { FormField, FormStep } from '../../../types'
import type { CaptchaSecrets } from '../composables/useCaptchaSecrets'
import { draftableType, translate } from '../../utils'
import type { FieldPosition } from '../../utils'
import { useFormsLocale } from '../composables/useForms'
import { computed, useModuleT } from '#imports'

// Settings of the selected field, shown inline under its row, top-down in the order an editor fills them in: content
// (label, texts, options), validation, behaviour (required, saved progress), placement and logic, and the key last.
// Type specific parts live in their own components.
const props = defineProps<{
  field: FormField
  at: FieldPosition
  child?: boolean
  /** The titles of the steps the field can move to; only given for stepped forms. */
  steps?: FormStep[]
  /** The fields the field's condition may look at. */
  conditionFields: FormField[]
  /** The fields a company lookup on the field may fill; no lookup settings without it (fields in a repeatable group). */
  lookupFields?: FormField[]
  /** The saved form; enables per-form secrets (captcha secret key). */
  formId?: string
  secrets: CaptchaSecrets
  /** Whether the form keeps saved progress (`submit.drafts`); the per-field switch only shows then. */
  drafts?: boolean
}>()
const emit = defineEmits<{
  patch: [patch: Partial<FormField>]
  rename: [key: string]
  moveToStep: [step: number]
}>()

const t = useModuleT('forms')
const locale = useFormsLocale()

const hasOptions = computed(() => props.field.type === 'select' || props.field.type === 'radio')
const hasPlaceholder = computed(() => ['text', 'email', 'tel', 'number', 'textarea', 'select'].includes(props.field.type))
// Text blocks and captchas take no answer, so they have no required/draft switches.
const answers = computed(() => props.field.type !== 'markdown' && props.field.type !== 'captcha')
const hasLength = computed(() => ['text', 'email', 'tel', 'textarea'].includes(props.field.type))

function setValidation(key: 'minLength' | 'maxLength' | 'min' | 'max', value: number | null | undefined) {
  const { [key]: _old, ...rest } = props.field.validation ?? {}
  const validation = value === null || value === undefined || Number.isNaN(value) ? rest : { ...rest, [key]: value }
  emit('patch', { validation: Object.keys(validation).length ? validation : undefined })
}

function patchCaptcha(patch: Partial<NonNullable<FormField['captcha']>>) {
  const next = Object.fromEntries(Object.entries({ ...props.field.captcha, ...patch }).filter(([, value]) => value !== undefined && value !== ''))
  emit('patch', { captcha: next })
}
</script>

<template>
  <div class="space-y-4 p-3">
    <!-- Content: what the visitor reads and picks from. -->
    <UFormField
      v-if="field.type === 'markdown'"
      :label="t('builder.content', 'Text (Markdown)')"
    >
      <FormBuilderText
        :model-value="field.content"
        multiline
        @update:model-value="emit('patch', { content: $event })"
      />
    </UFormField>
    <FormBuilderCaptchaSettings
      v-else-if="field.type === 'captcha' && secrets.captcha"
      :field="field"
      :form-id="formId"
      :secrets="secrets"
      @patch="patchCaptcha"
    />
    <template v-else>
      <UFormField :label="t('builder.label', 'Label')">
        <FormBuilderText
          :model-value="field.label"
          @update:model-value="emit('patch', { label: $event })"
        />
      </UFormField>
      <UFormField
        :label="t('builder.description', 'Description')"
        :description="t('builder.descriptionHint', 'Shown under the label. Supports **bold**, _italic_ and [links](https://…).')"
      >
        <FormBuilderText
          :model-value="field.description"
          @update:model-value="emit('patch', { description: $event })"
        />
      </UFormField>
      <UFormField
        :label="t('builder.help', 'Help')"
        :description="t('builder.helpHint', 'Longer guidance behind an info icon next to the label. Same formatting as the description.')"
      >
        <FormBuilderText
          :model-value="field.help"
          multiline
          @update:model-value="emit('patch', { help: $event })"
        />
      </UFormField>
      <UFormField
        v-if="hasPlaceholder"
        :label="t('builder.placeholder', 'Placeholder')"
      >
        <FormBuilderText
          :model-value="field.placeholder"
          @update:model-value="emit('patch', { placeholder: $event })"
        />
      </UFormField>
      <template v-if="field.type === 'text'">
        <UFormField :label="t('builder.inputIcon', 'Input icon')">
          <UInput
            :model-value="field.icon"
            placeholder="i-lucide-link"
            class="w-full"
            @update:model-value="emit('patch', { icon: $event?.trim() || undefined })"
          />
        </UFormField>
        <UFormField
          :label="t('builder.inputSuggestion', 'Suggested input')"
          :description="t('builder.inputSuggestionHint', 'Visitors can insert this text into the empty field.')"
        >
          <UInput
            :model-value="field.suggestedValue"
            class="w-full"
            @update:model-value="emit('patch', { suggestedValue: $event || undefined })"
          />
        </UFormField>
        <FormBuilderLookupSettings
          v-if="lookupFields"
          :field="field"
          :fill-fields="lookupFields"
          @patch="emit('patch', $event)"
        />
      </template>
      <FormBuilderPhoneSettings
        v-if="field.type === 'tel'"
        :field="field"
        @patch="emit('patch', $event)"
      />
      <FormBuilderOptions
        v-if="hasOptions"
        :options="field.options"
        @update:options="emit('patch', { options: $event })"
      />
    </template>

    <FormBuilderRepeatSettings
      v-if="field.type === 'repeat' && field.repeat"
      :config="field.repeat"
      :required="field.required"
      @update:config="emit('patch', { repeat: $event })"
    >
      <template #child="{ field: childField, patch }">
        <FormBuilderFieldSettings
          :field="childField"
          :at="at"
          :condition-fields="[]"
          :secrets="secrets"
          :drafts="drafts"
          child
          @patch="patch"
          @rename="patch({ key: $event })"
        />
      </template>
    </FormBuilderRepeatSettings>

    <!-- Validation: limits on the answer. -->
    <section
      v-if="hasLength || field.type === 'number'"
      class="space-y-2"
    >
      <h4 class="text-sm font-medium">
        {{ t('builder.validationTitle', 'Validation') }}
      </h4>
      <div class="grid grid-cols-2 gap-2">
        <template v-if="field.type === 'number'">
          <UFormField :label="t('builder.min', 'Minimum')">
            <UInputNumber
              :model-value="field.validation?.min"
              class="w-full"
              @update:model-value="setValidation('min', $event)"
            />
          </UFormField>
          <UFormField :label="t('builder.max', 'Maximum')">
            <UInputNumber
              :model-value="field.validation?.max"
              class="w-full"
              @update:model-value="setValidation('max', $event)"
            />
          </UFormField>
        </template>
        <template v-else>
          <UFormField :label="t('builder.minLength', 'Min length')">
            <UInputNumber
              :model-value="field.validation?.minLength"
              :min="0"
              class="w-full"
              @update:model-value="setValidation('minLength', $event)"
            />
          </UFormField>
          <UFormField :label="t('builder.maxLength', 'Max length')">
            <UInputNumber
              :model-value="field.validation?.maxLength"
              :min="1"
              class="w-full"
              @update:model-value="setValidation('maxLength', $event)"
            />
          </UFormField>
        </template>
      </div>
    </section>

    <!-- Behaviour: switches on how the answer is taken and kept. -->
    <div
      v-if="answers"
      class="space-y-3"
    >
      <USwitch
        :model-value="!!field.required"
        :label="t('builder.required', 'Required')"
        @update:model-value="emit('patch', { required: $event === true || undefined })"
      />
      <USwitch
        v-if="field.type === 'file'"
        :model-value="!!field.multiple"
        :label="t('builder.multiple', 'Allow several files')"
        @update:model-value="emit('patch', { multiple: $event === true || undefined })"
      />
      <USwitch
        v-if="drafts && draftableType(field.type)"
        :model-value="field.draft !== false"
        :label="t('builder.draft', 'Keep in saved progress')"
        :description="t('builder.draftHint', 'Turn off for sensitive answers such as bank details or ID numbers; they are then never stored in the browser.')"
        @update:model-value="emit('patch', { draft: $event === true ? undefined : false })"
      />
    </div>

    <!-- Logic: where the field sits and when it shows. -->
    <section
      v-if="!child"
      class="space-y-3"
    >
      <h4 class="text-sm font-medium">
        {{ t('builder.logicTitle', 'Placement and logic') }}
      </h4>
      <UFormField
        v-if="steps"
        :label="t('builder.step', 'Step')"
      >
        <USelect
          :model-value="at.step"
          :items="steps.map((s, i) => ({ value: i, label: `${i + 1}. ${translate(s.title, locale) || s.id}` }))"
          class="w-full"
          @update:model-value="emit('moveToStep', Number($event))"
        />
      </UFormField>
      <FormBuilderCondition
        :model-value="field.showIf"
        :fields="conditionFields"
        @update:model-value="emit('patch', { showIf: $event })"
      />
    </section>

    <UFormField
      :label="t('builder.key', 'Key')"
      :description="child
        ? t('builder.childKeyHint', 'Identifies the answer within a row. Letters, digits and underscores.')
        : t('builder.keyHint', 'Identifies the answer. Letters, digits and underscores.')"
    >
      <UInput
        :model-value="field.key"
        class="w-full font-mono"
        @update:model-value="emit('rename', String($event))"
      />
    </UFormField>
  </div>
</template>
